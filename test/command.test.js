/* The command this tool tells people to run. The name `aigrow` on npm is not
   ours: a command that takes it from there could hand a key to a stranger. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import * as words from '../src/words.js';
import { newHome, run, startSite, unguarded } from './helpers.js';

const ROOT = path.join(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const { VERSION, toRun } = words;
const NAMED = /https:\/\/aigrow\.gg\/aigrow-([\w.-]+?)\.(?:tgz|json)/g;

test('it is at our own address, with the version in it', async () => {
  assert.equal(VERSION, JSON.parse(read('package.json')).version);
  const line = `npx --allow-remote=root https://aigrow.gg/aigrow-${VERSION}.tgz`;
  assert.equal(toRun(), `  cd ~\n  ${line}`);
  assert.equal(toRun('undo'), `  cd ~\n  ${line} undo`);
  const site = await startSite();
  const help = await run(site.address, newHome(), ['--help']);
  assert.ok(help.output.includes(`${toRun()}\n`), help.output);
  assert.match(help.output, /Run it from your home folder: npx reads settings from the folder/);
  assert.match(help.output, /Command Prompt .*cd %USERPROFILE%/);
  const wrong = await run(site.address, newHome(), ['nonsense']);
  assert.ok(wrong.output.includes(`See:\n${toRun('--help')}`), wrong.output);
});

test('no message can give the npx line without cd ~ above it', () => {
  assert.equal(unguarded(`Then run: npx --allow-remote=root x`).length, 1);
  assert.deepEqual(unguarded(toRun('check')), []);
  assert.deepEqual(unguarded(read('README.md')), []);
  // One module knows the line, and toRun is all it gives of it.
  for (const [name, value] of Object.entries(words))
    if (typeof value === 'string') assert.doesNotMatch(value, /\bnpx\b/, name);
  for (const folder of ['bin', 'src'])
    for (const name of fs.readdirSync(path.join(ROOT, folder)))
      if (name !== 'words.js')
        assert.doesNotMatch(read(path.join(folder, name)), /\bnpx +-|\.tgz|\bCOMMAND\b/, name);
});

test('no text takes the package from npm, and the README names this version', () => {
  const files = ['README.md', 'package.json'];
  for (const folder of ['bin', 'src', 'test'])
    files.push(...fs.readdirSync(path.join(ROOT, folder)).map((name) => path.join(folder, name)));
  for (const file of files) assert.doesNotMatch(read(file), /npx +aigrow|aigrow@\w/, file);
  const named = [...read('README.md').matchAll(NAMED)].map(([, version]) => version);
  assert.ok(named.length > 1);
  assert.deepEqual([...new Set(named)], [VERSION]);
});

test('npm refuses to publish it', () => {
  const { private: isPrivate, publishConfig } = JSON.parse(read('package.json'));
  assert.equal(isPrivate, true);
  assert.equal(publishConfig, undefined);
  assert.ok(!fs.existsSync(path.join(ROOT, '.github', 'workflows', 'publish.yml')));
});
