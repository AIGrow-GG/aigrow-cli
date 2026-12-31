/* Stopped in the middle of a write: Ctrl+C and a polite stop wait for it, and
   what a hard one leaves behind goes with the next run. Windows has no signals
   to send. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { KEY, OWN, filesOf, newHome, read, run, startSite } from './helpers.js';

const site = await startSite();
const skip = process.platform === 'win32';
const CLAUDE = '.claude/settings.json';
const MINE = '{"env": {"ANTHROPIC_API_KEY": "mine"}}\n';

const connect = (at, env = {}) =>
  run(site.address, at, ['--all', '--no-test'], { env: { AIGROW_API_KEY: KEY, ...env } });
const undo = (at, env = {}) => run(site.address, at, ['undo'], { env });
const HOOK = `--import=${new URL('./stopper.js', import.meta.url).href}`;
const stopWith = (signal, at) => ({ NODE_OPTIONS: HOOK, STOP_WITH: signal, STOP_AT: at });
const killAt = (step) => ({ NODE_OPTIONS: HOOK, STOP_WITH: 'SIGKILL', STOP_STEP: String(step) });
const partsIn = (home) => Object.keys(filesOf(home)).filter((file) => file.endsWith('.part'));

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
])
  test(`${signal} during a write counts once everything is written`, { skip }, async () => {
    const at = newHome({ [CLAUDE]: MINE }, ['claude']);
    const stopped = await connect(at, stopWith(signal, 'settings.json'));
    assert.equal(stopped.code, code, stopped.output);
    assert.match(stopped.output, /Stopped\. .*\n {2}cd ~\n {2}npx .*\/aigrow-\S+\.tgz undo/);
    assert.doesNotMatch(stopped.output, /Nothing was changed/);
    assert.deepEqual(partsIn(at.home), []);
    assert.equal(JSON.parse(read(at.home, CLAUDE)).env.ANTHROPIC_AUTH_TOKEN, KEY);

    const half = await undo(at, stopWith(signal, 'settings.json'));
    assert.equal(half.code, code, half.output);
    assert.deepEqual(filesOf(at.home), { [CLAUDE]: MINE });
  });

test('what a hard stop leaves half written goes with the next run', { skip }, async () => {
  for (const next of [undo, connect]) {
    const at = newHome({ [CLAUDE]: MINE }, ['claude']);
    // Of another program, and of a run that is still going.
    const others = [
      '.claude/settings.json.part',
      `.claude/settings.json.aigrow-${process.pid}.part`,
    ];
    for (const other of others) fs.writeFileSync(path.join(at.home, other), 'x');
    await connect(at, stopWith('SIGKILL', 'settings.json'));
    const left = partsIn(at.home).filter((file) => !others.includes(file));
    assert.equal(left.length, 1);
    assert.ok(read(at.home, left[0]).includes(KEY), 'the key is in it');
    const { code, output } = await next(at);
    assert.equal(code, 0, output);
    assert.deepEqual(partsIn(at.home).sort(), others.sort());
  }
});

test(
  'killed at any step of the way, the next undo still gives everything back',
  { skip },
  async () => {
    const mine = { [CLAUDE]: MINE, '.codex/config.toml': 'model = "old"\nx = 1' };
    /** What is there but for a copy too many, which is no loss. */
    const settings = (home) =>
      Object.fromEntries(
        Object.entries(filesOf(home)).filter(([file]) => !file.startsWith(`${OWN}/`))
      );
    /** Whether the command was still at work at this step, and so was killed. */
    const killed = async (during, step) => {
      const at = newHome(mine, ['claude', 'codex', 'goose']);
      if (during === undo) await connect(at);
      const { code: ended } = await during(at, killAt(step));
      const { code, output } = await undo(at);
      const where = `${during.name}, step ${step}: ${output}`;
      assert.equal(code, 0, where);
      assert.deepEqual(settings(at.home), mine, where);
      assert.ok(!Object.values(filesOf(at.home)).some((text) => text.includes(KEY)), where);
      return ended === null;
    };
    for (const during of [connect, undo]) {
      let step = 0;
      for (let more = true; more; ) {
        const some = Array.from({ length: 8 }, () => killed(during, ++step));
        more = (await Promise.all(some)).every(Boolean);
      }
      assert.ok(step > 16, `${during.name} has more steps than ${step}`);
    }
  }
);
