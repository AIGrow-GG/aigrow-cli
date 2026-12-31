import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropMember, parse, setMember, valueAt } from '../src/json.js';
import { Refusal } from '../src/refusal.js';

const set = (text, steps, value) => setMember(text, steps, JSON.stringify(value, null, 2));

test('a new member goes first and leaves the rest as it was', () => {
  const before = '{\n  // mine\n  "a": 1, // one\n  "b": [1, 2,],\n}\n';
  const after = set(before, ['env', 'KEY'], 'x');
  assert.equal(
    after,
    '{\n  "env": {\n    "KEY": "x"\n  },\n  // mine\n  "a": 1, // one\n  "b": [1, 2,],\n}\n'
  );
  assert.equal(dropMember(after, ['env']), before);
});

test('it keeps to the indentation and the line ends of the file', () => {
  const tabs = set('{\n\t"a": 1\n}', ['b'], { c: 1 });
  assert.equal(tabs, '{\n\t"b": {\n\t\t"c": 1\n\t},\n\t"a": 1\n}');
  const windows = set('{\r\n    "a": 1\r\n}\r\n', ['b'], { c: 1 });
  assert.equal(windows, '{\r\n    "b": {\r\n        "c": 1\r\n    },\r\n    "a": 1\r\n}\r\n');
});

test('an empty file, an empty object and a missing one all take a member', () => {
  for (const text of ['', '{}', '{ }\n', '\uFEFF{}', '// only a comment\n'])
    assert.deepEqual(parse(set(text, ['a', 'b'], 1)), { a: { b: 1 } }, JSON.stringify(text));
});

test('a member that is there changes in its place', () => {
  const text = '{"x": 0, "model": "old", "y": 1}';
  assert.equal(set(text, ['model'], 'new'), '{"x": 0, "model": "new", "y": 1}');
});

test('a name written twice changes where a parser reads it', () => {
  const text = set('{"m": 1, "m": 2}', ['m'], 3);
  assert.equal(parse(text).m, 3);
});

test('a comment beside the bracket stays there', () => {
  const text = '{ // theme\n  "a": 1\n}';
  const after = set(text, ['b'], 2);
  assert.equal(after, '{ // theme\n  "b": 2,\n  "a": 1\n}');
  assert.equal(dropMember(after, ['b']), text);
});

test('what follows a member that goes never lands behind a comment', () => {
  const text = '{ // theme\n  "x": 1, "a": 2 }';
  assert.deepEqual(parse(dropMember(text, ['x'])), { a: 2 });
  const last = '{\n  "a": 1, // note\n  "x": 2\n}';
  assert.equal(dropMember(last, ['x']), '{\n  "a": 1 // note\n}');
});

test('an item of a list is known by what it holds, spaces aside', () => {
  const step = ['list', { holds: '{"id":"ours"' }];
  const text = '{"list": [{ "id": "mine" }]}';
  const added = set(text, step, { id: 'ours', n: 1 });
  assert.deepEqual(parse(added).list, [{ id: 'ours', n: 1 }, { id: 'mine' }]);
  assert.deepEqual(parse(set(added, step, { id: 'ours', n: 2 })).list[0].n, 2);
  assert.equal(dropMember(added, step), text);
});

test('what it cannot edit it says, and touches nothing', () => {
  const refuses = (text, words) =>
    assert.throws(
      () => set(text, ['env', 'a'], 1),
      (error) => error instanceof Refusal && words.test(error.message),
      text
    );
  refuses('{"env": null}', /"env" in it is null/);
  refuses('{"env": "text"}', /"env" in it is not an object/);
  refuses('[]', /not a JSON object/);
  for (const text of [
    '{',
    '{"a": }',
    '{"a" 1}',
    '{"a": 1 "b": 2}',
    '{a: 1}',
    '{"a": 1}}',
    '{"a: 1}',
  ])
    refuses(text, /not valid JSON/);
});

test('set and dropped again, any file comes back byte for byte', () => {
  // A small generator with a fixed seed: the same files at every run.
  let seed = 7;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const pick = (list) => list[next(list.length)];
  const gap = () => pick(['', ' ', '\n', '\n  ', '\r\n\t', ' /* c */ ', ' // "x": {,\n ', '\n\n']);
  const value = (depth) => {
    const kind = next(depth > 2 ? 3 : 5);
    if (kind === 0) return String(next(1000) - 500);
    if (kind === 1) return JSON.stringify(pick(['a', '// no', '}"{', '\\', 'è', '']));
    if (kind === 2) return pick(['true', 'null', '1.5e3']);
    const [open, close] = kind === 3 ? '{}' : '[]';
    const items = Array.from(
      { length: next(4) },
      (_, i) => `${gap()}${kind === 3 ? `"k${i}"${gap()}:${gap()}` : ''}${value(depth + 1)}${gap()}`
    );
    return open + (items.join(',') || gap()) + (items.length && next(3) === 0 ? ',' : '') + close;
  };
  for (let i = 0; i < 3000; i++) {
    const members = Array.from(
      { length: next(4) },
      (_, n) => `${gap()}"m${n}": ${value(0)}${gap()}`
    );
    const text = `${gap()}{${members.join(',') || gap()}}${gap()}`;
    const steps = pick([['new'], ['new', 'deep', 'er']]);
    const after = set(text, steps, { is: ['here'] });
    assert.deepEqual(JSON.parse(valueAt(after, steps)), { is: ['here'] }, text);
    const back = dropMember(after, steps.slice(0, 1));
    assert.deepEqual(parse(back), parse(text), text);
    // The one place with two right answers is the space inside an empty {}.
    if (members.length) assert.equal(back, text);
  }
});
