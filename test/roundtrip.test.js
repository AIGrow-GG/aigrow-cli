/* Connect, check and undo on the system this runs on, Windows included: the
   other files of tests have paths and modes of Linux and macOS in them. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { TOOLS } from '../src/tools.js';
import { KEY, filesOf, newHome, run, startSite } from './helpers.js';

test('every tool is connected, checked and put back on this system', async () => {
  const site = await startSite();
  const mine = '{\r\n  // mine\r\n  "theme": "dark"\r\n}\r\n';
  const at = newHome({ '.claude/settings.json': mine });
  const key = { env: { AIGROW_API_KEY: KEY } };

  const connected = await run(site.address, at, ['--all'], key);
  assert.equal(connected.code, 0, connected.output);
  const settings = path.join(at.home, '.claude', 'settings.json');
  assert.ok(fs.readFileSync(settings, 'utf8').includes(KEY));

  // As from a new terminal, which has the variable where a tool reads it.
  const checked = await run(site.address, at, ['check'], key);
  assert.equal(checked.code, 0, checked.output);
  for (const { name } of TOOLS) assert.match(checked.output, new RegExp(`${name} +connected`));

  const undone = await run(site.address, at, ['undo']);
  assert.equal(undone.code, 0, undone.output);
  assert.deepEqual(filesOf(at.home), { [path.join('.claude', 'settings.json')]: mine });
});
