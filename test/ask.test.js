import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { terminal } from '../src/ask.js';
import { Stopped } from '../src/stop.js';

/** A terminal that keeps what is shown and whether it echoes. */
function fakeTerminal() {
  const input = new PassThrough();
  const output = new PassThrough().setEncoding('utf8');
  const seen = { raw: [], shown: '' };
  input.setRawMode = (raw) => seen.raw.push(raw);
  output.on('data', (chunk) => (seen.shown += chunk));
  return { input, seen, ask: terminal(input, output) };
}

test('a pasted key does not show, and the terminal echoes again after it', async () => {
  const { input, seen, ask } = fakeTerminal();
  const answer = ask.secret('Key: ');
  input.write('\u001b[200~ag_se');
  input.write('cret \u001b[201~');
  input.write('\r');
  assert.equal(await answer, 'ag_secret');
  assert.equal(seen.shown, 'Key: \n');
  assert.deepEqual(seen.raw, [true, false]);
});

test('erase takes one character back, and Enter alone is an empty answer', async () => {
  const { input, ask } = fakeTerminal();
  const typed = ask.secret('Key: ');
  input.write('abx\u007fc\r');
  assert.equal(await typed, 'abc');
  const empty = ask.secret('Key: ');
  input.write('\r');
  assert.equal(await empty, '');
});

test('Ctrl+C stops it and gives the terminal back', async () => {
  const { input, seen, ask } = fakeTerminal();
  const answer = ask.secret('Key: ');
  input.write('ag_\u0003');
  await assert.rejects(answer, Stopped);
  assert.deepEqual(seen.raw, [true, false]);
});
