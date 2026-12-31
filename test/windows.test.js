/* What Windows gets, worked out on any system: paths, commands and the user
   variable. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addBlock } from '../src/block.js';
import { fileOf } from '../src/changes.js';
import { thisComputer } from '../src/computer.js';
import { TOOLS } from '../src/tools.js';
import { userVariable } from '../src/variable.js';
import { KEY } from './helpers.js';

const HOME = 'C:\\Users\\Ann Lee';
const env = {
  APPDATA: `${HOME}\\AppData\\Roaming`,
  LOCALAPPDATA: `${HOME}\\AppData\\Local`,
  SystemRoot: 'C:\\Windows',
};
const windows = thisComputer({ platform: 'win32', env, home: HOME });
const asked = { api: 'https://aigrow.gg', key: KEY, keyFile: windows.join(windows.own, 'key') };
const editsOf = (id) => TOOLS.find((tool) => tool.id === id).edits(windows, asked);

test('every settings file is where the tool looks for it', () => {
  const files = Object.fromEntries(
    TOOLS.map((tool) => [
      tool.id,
      tool.edits(windows, asked).map((edit) => windows.short(fileOf(windows, edit))),
    ])
  );
  assert.deepEqual(files, {
    'claude-code': ['~\\.claude\\settings.json'],
    'codex-cli': ['~\\.codex\\config.toml'],
    opencode: ['~\\.config\\opencode\\opencode.json'],
    cline: ['~\\.cline\\data\\settings\\providers.json'],
    aider: ['~\\AppData\\Local\\aigrow-cli\\aider.yml', '~\\.aider.conf.yml'],
    goose: [
      '~\\AppData\\Roaming\\Block\\goose\\config\\custom_providers\\aigrow.json',
      '~\\AppData\\Roaming\\Block\\goose\\config\\config.yaml',
    ],
    crush: ['~\\.config\\crush\\crushrc'],
    'gemini-cli': ['~\\.gemini\\settings.json', '~\\.gemini\\.env'],
    'qwen-code': ['~\\.qwen\\settings.json'],
    zed: ['~\\AppData\\Roaming\\Zed\\settings.json'],
    continue: ['~\\.continue\\.env', '~\\.continue\\config.yaml'],
  });
});

test('a path of Windows in a YAML file stays one path', () => {
  const [, conf] = editsOf('aider');
  assert.match(
    addBlock('', conf.block),
    /^model-settings-file: 'C:\\Users\\Ann Lee\\AppData\\Local\\aigrow-cli\\aider\.yml'$/m
  );
});

test('the tools that read a file with cat elsewhere read the variable here', () => {
  const text = JSON.stringify(['codex-cli', 'opencode', 'goose', 'crush'].map(editsOf));
  assert.ok(!/\bcat\b|\{file:/.test(text));
  assert.equal(text.match(/AIGROW_API_KEY/g).length, 4);
  assert.ok(!text.includes(KEY));
  const readers = TOOLS.filter((tool) => tool.readsVariable).map(({ id }) => id);
  assert.deepEqual(readers, ['codex-cli', 'opencode', 'goose', 'crush', 'zed']);
});

test('the key reaches PowerShell in the environment, never in the command line', () => {
  const calls = [];
  const variable = userVariable(windows, (shell, words, options) => {
    calls.push({ shell, words, env: options.env });
    return { status: 0, stdout: 'before\r\n' };
  });
  assert.equal(variable.get(), 'before');
  variable.set(KEY);
  assert.equal(
    calls[1].shell,
    'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    'by its whole path: a file of that name in the current folder is not run'
  );
  assert.ok(!calls[1].words.join(' ').includes(KEY));
  assert.equal(calls[1].env.AIGROW_NEW_VALUE, KEY);
  const broken = userVariable(windows, () => ({ status: 1 }));
  assert.throws(() => broken.set(KEY), /did not let the variable AIGROW_API_KEY be set/);
});
