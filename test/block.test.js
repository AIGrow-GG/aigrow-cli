import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addBlock, dropBlock, isOnlyOurs } from '../src/block.js';
import { Refusal } from '../src/refusal.js';
import { COMMAND } from '../src/words.js';

const TOML = {
  format: 'toml',
  place: 'top',
  keys: ['model', 'model_provider', 'model_providers.aigrow'],
  lines: ['model = "new"', 'model_provider = "aigrow"'],
};
const YAML = {
  format: 'yaml',
  place: 'end',
  keys: ['model', 'files'],
  lines: ['model: new'],
};
const MODELS = {
  format: 'yaml',
  place: 'models',
  keys: [],
  first: ['name: Main'],
  lines: ['- name: AIGROW one', '  model: one'],
};
const OPEN = `# >>> AIGROW setup (undo, from your home folder: ${COMMAND} undo)`;
const CLOSE = '# <<< AIGROW setup';

/** The lines still in use, ours and the comments aside. */
const inUse = (text) => text.split('\n').filter((line) => line && !line.startsWith('#'));

test('TOML: our lines stand at the top, and the ones they replace step aside', () => {
  const text = '# mine\nmodel = "old"\neffort = "high"\n\n[profiles.x]\nmodel = "kept"\n';
  const after = addBlock(text, TOML);
  assert.equal(
    after,
    `${OPEN}\nmodel = "new"\nmodel_provider = "aigrow" ${CLOSE}\n# mine\n#aigrow# model = "old"\neffort = "high"\n\n[profiles.x]\nmodel = "kept"\n`
  );
  assert.equal(dropBlock(after, TOML, text), text);
  assert.equal(addBlock(after, TOML), after, 'a second time changes nothing');
});

test('TOML: a setting over many lines steps aside whole, however its name is written', () => {
  const text = `"model" = """
one # not a comment
[not a table]
model = "inside a string"
"""
model_providers . "aigrow" . args = [
  "a", # ]
  ["b"],
]
notify = [
  "x",
]
model = 'last' # not twice in real life
`;
  assert.deepEqual(inUse(addBlock(text, TOML)), [
    'model = "new"',
    `model_provider = "aigrow" ${CLOSE}`,
    'notify = [',
    '  "x",',
    ']',
  ]);
  assert.equal(dropBlock(addBlock(text, TOML), TOML, text), text);
});

test('TOML: an older table of ours steps aside with its subtables, the others stay', () => {
  const text =
    '[model_providers.aigrow]\nname = "Old"\n\n[model_providers.aigrow.http_headers]\nx = "1"\n\n[model_providers.mine]\nname = "Mine"\n';
  assert.deepEqual(inUse(addBlock(text, TOML)).slice(2), [
    '[model_providers.mine]',
    'name = "Mine"',
  ]);
});

test('TOML: a file in which our line would be an error is left alone', () => {
  for (const text of ['[model_providers]\n', '[ "model_providers" ]\n', 'model_providers = {}\n'])
    assert.throws(() => addBlock(text, TOML), Refusal, text);
});

test('YAML: our lines stand at the end, and a list under a replaced name goes with it', () => {
  const text = 'dark: true\n"model": old\nfiles:\n  - a\n\n  - b\nread: c';
  const after = addBlock(text, YAML);
  assert.deepEqual(inUse(after), ['dark: true', 'read: c', 'model: new']);
  assert.equal(dropBlock(after, YAML, text), `${text}\n`);
});

test('YAML: written in a way that a line at the end would break, it is left alone', () => {
  for (const text of ['{model: old}\n', '- a\n', 'a: 1\n---\nb: 2\n', '  a: 1\n', '[1]\n'])
    assert.throws(() => addBlock(text, YAML), Refusal, text);
  assert.doesNotThrow(() => addBlock('---\n# c\na: 1\n', YAML));
});

test('a list of models: ours comes first, as far in as the others', () => {
  const block = (pad) => [OPEN, ...MODELS.lines, CLOSE].map((line) => `${pad}${line}\n`).join('');
  const text = 'name: Mine\nmodels:\n    # daily\n    - name: Local\ncontext: []\n';
  const after = addBlock(text, MODELS);
  assert.equal(
    after,
    `name: Mine\nmodels:\n${block('    ')}    # daily\n    - name: Local\ncontext: []\n`
  );
  assert.equal(dropBlock(after, MODELS, text), text);

  const none = addBlock('name: Mine\n', MODELS);
  assert.equal(none, `name: Mine\nmodels:\n${block('  ')}`);
  assert.equal(dropBlock(none, MODELS), 'name: Mine\n', 'no empty list stays behind');
  assert.throws(() => addBlock('models: []\n', MODELS), Refusal);

  const fresh = addBlock('', MODELS);
  assert.equal(fresh, `name: Main\nmodels:\n${block('  ')}`);
  assert.ok(isOnlyOurs(dropBlock(fresh, MODELS), MODELS));
});

test('the line ends of Windows and a byte order mark stay', () => {
  const text = '\uFEFFmodel = "old"\r\nx = 1\r\n';
  const after = addBlock(text, TOML);
  assert.ok(after.startsWith(`\uFEFF${OPEN}\r\n`));
  assert.ok(!/[^\r]\n/.test(after));
  assert.equal(dropBlock(after, TOML, text), text);
});

test('when the tool wrote the file anew without comments, our words go and yours come back', () => {
  const original = 'provider: mine\nmodel: old\n';
  assert.equal(
    dropBlock('provider: mine\nmodel: new\nadded: 1\n', YAML, original),
    'provider: mine\nadded: 1\nmodel: old\n'
  );
  assert.equal(
    dropBlock('model = "new"\nmodel_provider = "aigrow"\nx = 1\n', TOML, 'model = "old"\n[a]\n'),
    'model = "old"\nx = 1\n'
  );
  assert.equal(
    dropBlock('models:\n- name: AIGROW one\n  model: one\n- name: Mine\n', MODELS),
    'models:\n- name: Mine\n'
  );
});

test('what others changed in our block stays, a whole setting at a time', () => {
  const site = (text) => /https:\/\/[\w.]+/.exec(text)?.[0];
  const isOurs = (now, set) => now === set || (site(set) && site(now) === site(set));
  const drop = (text, block, original) => dropBlock(text, block, original, isOurs);

  const list = { ...MODELS, lines: ['- name: AIGROW one', '  url: https://aigrow.gg', '  x: 1'] };
  const mine = 'models:\n    - name: Local\n';
  const connected = addBlock(mine, list);
  assert.equal(drop(connected.replace('x: 1', 'x: 2\n      y: 3'), list), mine);
  assert.equal(
    drop(connected.replace('url: https://aigrow.gg', 'url: https://another.example'), list),
    'models:\n    - name: AIGROW one\n      url: https://another.example\n      x: 1\n    - name: Local\n'
  );
  const beside = connected.replace('      x: 1\n', '      x: 1\n    - name: Mine\n      z: 1\n');
  assert.equal(drop(beside, list), 'models:\n    - name: Mine\n      z: 1\n    - name: Local\n');

  const shell = {
    format: 'shell',
    place: 'end',
    keys: [],
    lines: ['provider add aigrow \\', '  --url https://aigrow.gg', 'model large aigrow/one'],
  };
  const rc = addBlock('a 1\n', shell);
  assert.equal(
    drop(rc.replace('model large aigrow/one', 'model large mine/two'), shell),
    'a 1\nmodel large mine/two\n'
  );
  assert.equal(
    drop(rc.replace('--url https://aigrow.gg', '--url https://another.example'), shell),
    'a 1\nprovider add aigrow \\\n  --url https://another.example\n'
  );

  // Set anew, inside our block or below it, a setting comes back once.
  const toml = addBlock('model = "old"\nx = 1\n', TOML);
  assert.equal(drop(toml.replace('"new"', '"newer"'), TOML), 'model = "newer"\nx = 1\n');
  assert.equal(drop(`${toml}model = "newer"\n`, TOML), 'x = 1\nmodel = "newer"\n');
  assert.equal(
    drop('model = "newer"\nmodel_provider = "aigrow"\nx = 1\n', TOML, 'model = "old"\n'),
    'model = "newer"\nx = 1\n'
  );
});

test('with half of the marks gone it touches nothing and says which is missing', () => {
  const text = `${OPEN}\nmodel = "new"\nx = 1\n`;
  assert.throws(() => addBlock(text, TOML), /"# <<< AIGROW setup" is missing/);
  assert.throws(() => dropBlock(text, TOML), /is missing/);
});
