/* The whole command in homes to throw away, against a stand-in for the API. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { TOOLS } from '../src/tools.js';
import { KEY, OTHER_KEY, copiesIn, filesOf, newHome, read, run, startSite } from './helpers.js';

const site = await startSite();
beforeEach(() => Object.assign(site, { asked: [], answers: {}, credit: 12.5 }));

const POSIX = process.platform !== 'win32';
const cli = (at, words, options) => run(site.address, at, words, options);
const ALL = { env: { AIGROW_API_KEY: KEY } };
const connectAll = (at) => cli(at, ['--all'], ALL);
const modeOf = (home, file) => fs.statSync(path.join(home, file)).mode & 0o777;

/** Settings as people have them, each with something ours must replace. */
const LIVED_IN = {
  '.claude/settings.json':
    '{\n  "model": "opus",\n  "env": {\n    "EDITOR": "vim",\n    "ANTHROPIC_MODEL": "claude-opus-5-5"\n  },\n  "permissions": { "allow": ["Bash(ls // *)"] }\n}\n',
  '.codex/config.toml':
    '# mine\nmodel = "gpt-6.1-sol"\nsandbox_mode = "read-only"\n\n[projects."/home/me/shop"]\ntrust_level = "trusted"\nmodel = "kept"\n',
  '.config/opencode/opencode.jsonc':
    '{\n  // my theme\n  "model": "anthropic/claude-sonnet-5-5", // daily\n  "provider": {\n    "mine": { "options": { "baseURL": "http://localhost/v1" }, },\n  },\n}\n',
  '.cline/data/settings/providers.json':
    '{"version":1,"lastUsedProvider":"cline","providers":{"cline":{"settings":{"provider":"cline"}}}}',
  '.aider.conf.yml': '# mine\nmodel: gpt-4o\nread:\n  - CONVENTIONS.md',
  '.config/goose/config.yaml': 'active_provider: openai\nextensions: {}\n',
  '.config/crush/crushrc': 'permissions allow view\n',
  '.gemini/settings.json':
    '{\n\t"security": {\n\t\t"auth": {\n\t\t\t"selectedType": "x"\n\t\t}\n\t}\n}',
  '.gemini/.env': 'GOOGLE_CLOUD_PROJECT="mine"\n',
  '.qwen/settings.json': '{\n    "model": { "name": "qwen3-coder" }\n}\n',
  '.config/zed/settings.json': '// Zed settings\n{\n  "theme": "One Dark",\n}\n',
  '.continue/config.yaml': 'name: Mine\nmodels:\n    - name: Local\n      provider: ollama\n',
};

test('connects every tool on an empty home, says what it wrote, and undo leaves nothing', async () => {
  const at = newHome();
  const { code, output } = await connectAll(at);
  assert.equal(code, 0, output);
  assert.match(output, /accepted: \$12\.50 of credit left/);
  assert.match(output, /gpt-6-luna answered in [\d.]+ seconds\. It cost \$0\.000012 of credit/);
  assert.match(output, /Now, in the folder of your project, type: claude {2}or {2}codex/);
  assert.ok(!output.includes(KEY), 'the key is never printed whole');

  const { env } = JSON.parse(read(at.home, '.claude/settings.json'));
  assert.equal(env.ANTHROPIC_BASE_URL, site.address);
  assert.equal(env.ANTHROPIC_AUTH_TOKEN, KEY);
  if (POSIX)
    for (const [file, text] of Object.entries(filesOf(at.home)))
      if (text.includes(KEY)) assert.equal(modeOf(at.home, file), 0o600, file);

  const again = await connectAll(at);
  assert.equal(again.code, 0, again.output);
  assert.match(again.output, /already set {2}~\/\.claude\/settings\.json/);

  const undone = await cli(at, ['undo']);
  assert.equal(undone.code, 0, undone.output);
  assert.deepEqual(filesOf(at.home), {});
  assert.deepEqual(fs.readdirSync(at.home), [], 'the folders it made go too');
});

test('keeps what was in the settings, copies it first, and gives back the same bytes', async () => {
  const at = newHome(LIVED_IN);
  if (POSIX) fs.chmodSync(path.join(at.home, '.claude/settings.json'), 0o644);
  const { code, output } = await connectAll(at);
  assert.equal(code, 0, output);

  const claude = JSON.parse(read(at.home, '.claude/settings.json'));
  assert.equal(claude.env.EDITOR, 'vim');
  assert.equal(claude.env.ANTHROPIC_MODEL, 'claude-opus-5.6');
  // What its titles and summaries run on.
  assert.equal(claude.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, 'claude-haiku-5.5');
  assert.deepEqual(claude.permissions, { allow: ['Bash(ls // *)'] });
  assert.match(read(at.home, '.config/opencode/opencode.jsonc'), /\/\/ my theme\n.*\/\/ daily\n/s);
  assert.ok(!fs.existsSync(path.join(at.home, '.config/opencode/opencode.json')));

  // A dated copy of each file, for its owner alone.
  const copies = copiesIn(at.home);
  assert.deepEqual(
    copies.map((copy) => read(at.home, copy)).sort(),
    Object.values(LIVED_IN).sort()
  );
  for (const copy of copies) {
    assert.match(path.basename(copy), /^[a-z-]+\.[\w.]+\.\d{4}-\d\d-\d\d-\d{6}(-\d)?\.bak$/);
    if (POSIX) assert.equal(modeOf(at.home, copy), 0o600);
  }

  await connectAll(at);
  assert.equal(copiesIn(at.home).length, copies.length, 'a second run copies nothing new');
  const undone = await cli(at, ['undo']);
  assert.equal(undone.code, 0, undone.output);
  assert.deepEqual(filesOf(at.home), LIVED_IN);
  if (POSIX) assert.equal(modeOf(at.home, '.claude/settings.json'), 0o644);
});

test('undo after others changed the files: their changes stay, ours go', async () => {
  const at = newHome(LIVED_IN);
  await connectAll(at);
  const claude = path.join(at.home, '.claude/settings.json');
  const codex = path.join(at.home, '.codex/config.toml');
  const change = () => {
    fs.writeFileSync(claude, fs.readFileSync(claude, 'utf8').replace('"vim"', '"nano"'));
    fs.appendFileSync(codex, '\n[features]\nshell_snapshot = true\n');
  };
  change();
  // A new key on top of that: a second copy is made.
  site.answers['/v1/balance'] = [200, { remaining: 1 }];
  const second = await cli(at, ['--all', '--no-test'], { env: { AIGROW_API_KEY: OTHER_KEY } });
  assert.equal(second.code, 0, second.output);

  const { code, output } = await cli(at, ['undo']);
  assert.equal(code, 0, output);
  assert.match(output, /settings\.json {2}AIGROW taken out; it has changed since/);
  assert.equal(
    read(at.home, '.claude/settings.json'),
    LIVED_IN['.claude/settings.json'].replace('vim', 'nano')
  );
  assert.equal(
    read(at.home, '.codex/config.toml'),
    `${LIVED_IN['.codex/config.toml']}\n[features]\nshell_snapshot = true\n`
  );
  const copies = copiesIn(at.home);
  // Codex reads the key from a file, so a new one changes nothing in its own.
  assert.equal(copies.length, 3, 'both copies of one and the only one of the other stay');
  for (const [file, text] of Object.entries(filesOf(at.home)))
    if (!copies.includes(file)) assert.ok(!text.includes(KEY) && !text.includes(OTHER_KEY), file);
});

test('undo of one tool leaves the others connected', async () => {
  const at = newHome({}, ['claude', 'codex']);
  await connectAll(at);
  const { code, output } = await cli(at, ['undo', '--tools', 'claude-code']);
  assert.equal(code, 0, output);
  assert.ok(!fs.existsSync(path.join(at.home, '.claude')));
  const checked = await cli(at, ['check']);
  assert.match(checked.output, /Claude Code {2}not connected/);
  assert.match(checked.output, /Codex CLI {4}connected/);
});

test('undo when a file is gone, or its copy is', async () => {
  const at = newHome(LIVED_IN, ['claude', 'aider']);
  await connectAll(at);
  fs.rmSync(path.join(at.home, '.claude/settings.json'));
  for (const copy of copiesIn(at.home).filter((file) => file.includes('aider')))
    fs.rmSync(path.join(at.home, copy));
  const { code, output } = await cli(at, ['undo']);
  assert.equal(code, 0, output);
  assert.equal(read(at.home, '.claude/settings.json'), LIVED_IN['.claude/settings.json']);
  assert.match(output, /the copy of the old one is gone/);
  assert.equal(read(at.home, '.aider.conf.yml'), `${LIVED_IN['.aider.conf.yml']}\n`);
});

test('undo with nothing to undo says so', async () => {
  const { code, output } = await cli(newHome(), ['undo']);
  assert.equal(code, 0);
  assert.match(output, /changed nothing here/);
});

test('settings that cannot be read are left alone, with the lines to add by hand', async () => {
  const broken = {
    '.claude/settings.json': '{"env": {',
    '.codex/config.toml': '[model_providers]\n',
  };
  const at = newHome(broken, ['claude', 'codex', 'aider']);
  const { code, output } = await connectAll(at);
  assert.equal(code, 1, output);
  assert.match(output, /settings\.json was left alone: it is not valid JSON/);
  assert.match(output, /"ANTHROPIC_AUTH_TOKEN": "ag_your_key_here"/);
  assert.match(output, /config\.toml was left alone: it is written in a way/);
  assert.match(output, /model_providers\.aigrow = \{/);
  assert.match(output, /of your project, type: aider/, 'the others are connected all the same');
  assert.ok(!output.includes(KEY));
  for (const [file, text] of Object.entries(broken)) assert.equal(read(at.home, file), text);
  const looked = await cli(at, ['check']);
  assert.match(
    looked.output,
    /Claude Code {2}not connected: .*settings\.json: it is not valid JSON/
  );
});

test('a tool with two files changes both or none', async () => {
  const at = newHome({ '.continue/config.yaml': 'models: []\n', '.continue/.env': 'A=1\n' }, [
    'cn',
  ]);
  const { code } = await connectAll(at);
  assert.equal(code, 1);
  assert.deepEqual(filesOf(at.home), {
    '.continue/config.yaml': 'models: []\n',
    '.continue/.env': 'A=1\n',
  });
  assert.ok(!fs.existsSync(path.join(at.home, '.config')), 'with nothing connected no key stays');
});

test('a wrong key: nothing is written, and it says where to make another', async () => {
  const at = newHome(LIVED_IN);
  const { code, output } = await cli(at, ['--all'], { env: { AIGROW_API_KEY: OTHER_KEY } });
  assert.equal(code, 1);
  assert.match(output, /AIGROW does not accept this key: Invalid or revoked API key/);
  assert.match(output, /Nothing was changed/);
  assert.deepEqual(filesOf(at.home), LIVED_IN);
});

test('a key that is not whole is never sent', async () => {
  for (const [key, words] of [
    [KEY.slice(0, 20), /20 characters, and a whole key has 46/],
    ['AG-ABCD-EFGH-IJKL', /looks like a redemption code/],
    ['sk_other', /not an AIGROW key/],
    [`${KEY.slice(0, 45)}"`, /holds a character no AIGROW key has/],
  ]) {
    const { code, output } = await cli(newHome(), ['--all'], { env: { AIGROW_API_KEY: key } });
    assert.equal(code, 1);
    assert.match(output, words);
  }
  assert.deepEqual(site.asked, []);
});

test('a key with no credit: the settings are written, no request is sent', async () => {
  site.credit = 0;
  const at = newHome({}, ['claude']);
  const { code, output } = await connectAll(at);
  assert.equal(code, 0, output);
  assert.match(output, /The key has no credit yet, so no request was sent/);
  assert.ok(!site.asked.some(({ at: path }) => path === '/v1/chat/completions'));
  const looked = await cli(at, ['check']);
  assert.equal(looked.code, 1);
  assert.match(looked.output, /connected, but its key has no credit left/);
});

test('a 402 on the test request says the credit is what is missing', async () => {
  site.answers['/v1/chat/completions'] = [402, { error: { message: 'Balance too low.' } }];
  const { code, output } = await connectAll(newHome({}, ['claude']));
  assert.equal(code, 1);
  assert.match(output, /The settings are written, but .*there is no credit left for it to spend/);
  assert.match(output, /Add credit at https:\/\/aigrow\.gg\/dashboard\/api\/credit/);
});

test('no network, a broken server and a redirect: nothing is written', async () => {
  const at = newHome(LIVED_IN);
  const away = await run('http://127.0.0.1:1', at, ['--all'], ALL);
  assert.equal(away.code, 1);
  assert.match(away.output, /127\.0\.0\.1:1 could not be reached .*Check your internet connection/);
  site.answers['/v1/balance'] = [502, {}];
  assert.match((await connectAll(at)).output, /answered with an error \(502\)/);
  const other = await startSite();
  site.answers['/v1/balance'] = [302, {}, { location: `${other.address}/v1/balance` }];
  assert.match((await connectAll(at)).output, /could not be reached/);
  assert.deepEqual(other.asked, [], 'the key does not follow a redirect');
  site.answers['/v1/balance'] = [403, { error: { message: 'Suspended.\u001b[31m Write us.' } }];
  assert.match((await connectAll(at)).output, /aigrow: Suspended\. \[31m Write us\./);
  assert.deepEqual(filesOf(at.home), LIVED_IN);
});

test('when the first small model does not answer the next one is asked', async () => {
  site.answers['/v1/chat/completions'] = [503, { error: { message: 'Down.' } }];
  const { code, output } = await connectAll(newHome({}, ['claude']));
  assert.equal(code, 1);
  assert.match(output, /the models tried did not answer/);
  assert.equal(site.asked.filter(({ at: path }) => path === '/v1/chat/completions').length, 3);
});

test(
  'a linked settings file stays a link, and the file behind it changes',
  { skip: !POSIX },
  async () => {
    const at = newHome({ 'dotfiles/claude.json': '{"a": 1}\n' }, ['claude']);
    fs.mkdirSync(path.join(at.home, '.claude'));
    const link = path.join(at.home, '.claude/settings.json');
    fs.symlinkSync('../dotfiles/claude.json', link);
    const { code, output } = await connectAll(at);
    assert.equal(code, 0, output);
    assert.ok(fs.lstatSync(link).isSymbolicLink());
    assert.equal(JSON.parse(read(at.home, 'dotfiles/claude.json')).env.ANTHROPIC_AUTH_TOKEN, KEY);
    await cli(at, ['undo']);
    assert.ok(fs.lstatSync(link).isSymbolicLink());
    assert.equal(read(at.home, 'dotfiles/claude.json'), '{"a": 1}\n');

    fs.rmSync(path.join(at.home, 'dotfiles/claude.json'));
    assert.match((await connectAll(at)).output, /it is a link that leads nowhere/);
    fs.rmSync(link);
    fs.symlinkSync('settings.json', link);
    assert.match((await connectAll(at)).output, /a link that leads round in a circle/);
  }
);

const isRoot = process.getuid?.() === 0;
test(
  'a read-only file, and a folder nobody may write in, are left alone',
  { skip: !POSIX || isRoot },
  async () => {
    const at = newHome({ '.claude/settings.json': '{}', '.gemini/x': '' }, ['claude', 'gemini']);
    fs.chmodSync(path.join(at.home, '.claude/settings.json'), 0o444);
    fs.chmodSync(path.join(at.home, '.gemini'), 0o500);
    const { code, output } = await connectAll(at);
    assert.equal(code, 1);
    assert.match(output, /settings\.json was left alone: it is read-only for you/);
    assert.match(
      output,
      /\.gemini\/settings\.json was left alone: it could not be written \(EACCES\)/
    );
    assert.equal(read(at.home, '.claude/settings.json'), '{}');
    assert.equal((await cli(at, ['undo'])).code, 0);
    assert.deepEqual(filesOf(at.home), { '.claude/settings.json': '{}', '.gemini/x': '' });
  }
);

test('a file that is not UTF-8 is left alone', async () => {
  const at = newHome({}, ['claude']);
  fs.mkdirSync(path.join(at.home, '.claude'));
  const bytes = Buffer.from('\uFEFF{"a": 1}', 'utf16le');
  fs.writeFileSync(path.join(at.home, '.claude/settings.json'), bytes);
  assert.match((await connectAll(at)).output, /it is not saved as UTF-8 text/);
  assert.deepEqual(fs.readFileSync(path.join(at.home, '.claude/settings.json')), bytes);
});

const hasGit = spawnSync('git', ['--version']).status === 0;
test('the key stays out of a file git would commit', { skip: !hasGit }, async () => {
  const at = newHome({ '.claude/settings.json': '{}\n' }, ['claude']);
  spawnSync('git', ['init', '-q', at.home]);
  const { code, output } = await connectAll(at);
  assert.equal(code, 1);
  assert.match(output, /it is in a git repository, and your key would be in it/);
  assert.equal(read(at.home, '.claude/settings.json'), '{}\n');
  fs.writeFileSync(path.join(at.home, '.gitignore'), '.claude/\n');
  assert.equal((await connectAll(at)).code, 0, 'an ignored file is fine');
});

test('no answer from git is not a no', { skip: !hasGit }, async () => {
  const says = (words) => `[ "$LC_ALL" = C ] || exit 128\necho "fatal: ${words}" >&2\nexit 128`;
  const owner = says("detected dubious ownership in repository at '/x'");
  const none = says('not a git repository (or any of the parent directories): .git');
  const gone = says('not a git repository: /gone/.git/worktrees/x');
  const connects = async (script, repository, env = {}) => {
    const at = newHome({ '.claude/settings.json': '{}\n' }, ['claude']);
    if (repository) spawnSync('git', ['init', '-q', at.home]);
    if (script)
      fs.writeFileSync(path.join(at.bin, 'git'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    const PATH = script === null ? at.bin : `${at.bin}:/usr/bin:/bin`;
    const { code, output } = await cli(at, ['--all'], { env: { ...ALL.env, PATH, ...env } });
    const holdsKey = read(at.home, '.claude/settings.json').includes(KEY);
    assert.equal(holdsKey, code === 0, output);
    if (!holdsKey) assert.match(output, /without an answer from git .*--in-repo/);
    return holdsKey;
  };
  for (const script of [owner, gone, 'exit 1', 'kill -9 $$', null]) {
    assert.equal(await connects(script, true), false, `in a repository: ${script}`);
    assert.equal(await connects(script, false), true, `in none: ${script}`);
  }
  assert.equal(await connects(none, true), true, 'git says that it is none');
  // Without the settings of the system, which can trust every folder.
  const another = { GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_NOSYSTEM: '1' };
  assert.equal(await connects('', true, another), false, 'git itself, and the owner is another');
});

test('settings the script of the site wrote are left to its own undo', async () => {
  const at = newHome({ '.claude/settings.json': '{}\n' }, ['claude']);
  const kept = path.join(at.home, '.claude/settings.json').replaceAll('/', '%');
  fs.mkdirSync(path.join(at.home, '.config/aigrow/backup'), { recursive: true });
  fs.writeFileSync(path.join(at.home, '.config/aigrow/backup', kept), '{}\n');
  assert.match((await connectAll(at)).output, /the setup script of aigrow\.gg wrote it earlier/);
  assert.equal(read(at.home, '.claude/settings.json'), '{}\n');
  assert.match((await cli(at, ['undo'])).output, /curl -fsSL https:\/\/aigrow\.gg\/setup\.sh/);
});

test('a dry run writes nothing, sends nothing and shows what it would write', async () => {
  const at = newHome(LIVED_IN);
  const { code, output } = await cli(at, ['--all', '--dry-run']);
  assert.equal(code, 0, output);
  assert.match(
    output,
    /~\/\.claude\/settings\.json\n[^~]*"ANTHROPIC_AUTH_TOKEN": "ag_your_key_here"/
  );
  assert.match(output, /~\/\.codex\/config\.toml\n[^~]*model = "gpt-6\.2-sol"/);
  assert.match(output, /GEMINI_API_KEY=ag_your_key_here/);
  assert.match(output, /"envKey": "AIGROW_API_KEY"/);
  assert.match(output, /max_tokens: 64000/);
  assert.match(output, /Nothing was written, and nothing was sent/);
  assert.deepEqual(filesOf(at.home), LIVED_IN);
  assert.deepEqual(site.asked, []);
});

test('a dry run shows nothing of what is in the files now, secrets least of all', async () => {
  // No name says that the second of these is a secret, on one line or on two.
  const args = ['--api-key', 'pa55'];
  const claude = {
    mcpServers: { mine: { command: 'x', args } },
    env: { ANTHROPIC_API_KEY: 'pa55' },
  };
  const cline = { settings: { apiKey: 'pa55', args } };
  const files = {
    '.claude/settings.json': JSON.stringify(claude),
    '.cline/data/settings/providers.json': JSON.stringify(
      { providers: { anthropic: cline } },
      null,
      2
    ),
    '.qwen/settings.json': JSON.stringify({ mcpServers: { mine: { args } } }, null, 2),
    '.gemini/.env': "GEMINI_API_KEY='pa55'\n",
    '.codex/config.toml': 'model = "pa55"\nargs = [\n  "--api-key",\n  "pa55"\n]\n',
    '.aider.conf.yml': 'model: pa55\nset-env:\n  - pa55\n',
    '.config/crush/crushrc': 'provider add mine --api-key pa55 --type openai\n',
  };
  const { code, output } = await cli(newHome(files), ['--all', '--dry-run']);
  assert.equal(code, 0, output);
  assert.ok(!output.includes('pa55'), output);
});

test('an option a command does not have stops it before it does anything', async () => {
  const at = newHome({ '.claude/settings.json': '{}\n' }, ['claude']);
  await connectAll(at);
  const connected = filesOf(at.home);
  site.asked = [];
  for (const words of [
    ['undo', '--dry-run'],
    ['undo', '--all'],
    ['check', '--dry-run'],
    ['check', '--no-test'],
    ['check', '--key-stdin'],
    ['undo', '--in-repo'],
  ]) {
    const { code, output } = await cli(at, words);
    assert.equal(code, 2, output);
    assert.match(output, new RegExp(`${words[0]} does not take ${words[1]}`));
  }
  assert.deepEqual(filesOf(at.home), connected);
  assert.deepEqual(site.asked, []);
});

test(
  'undo leaves a file with a key of ours in it to its owner alone',
  { skip: !POSIX },
  async () => {
    const codex = '.codex/config.toml';
    const settings = '.claude/settings.json';
    const older = JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: OTHER_KEY } });
    const at = newHome({ [settings]: older, [codex]: 'x = 1\n', '.aider.conf.yml': 'x: 1\n' });
    for (const file of [settings, codex, '.aider.conf.yml'])
      fs.chmodSync(path.join(at.home, file), 0o644);
    await connectAll(at);
    // The key typed in a second time, where undo does not look for it.
    fs.appendFileSync(path.join(at.home, codex), `y = "${KEY}"\n`);
    const { code, output } = await cli(at, ['undo']);
    assert.equal(code, 0, output);
    assert.equal(read(at.home, settings), older);
    assert.equal(read(at.home, codex), `x = 1\ny = "${KEY}"\n`);
    assert.equal(modeOf(at.home, settings), 0o600, 'an older key, there before');
    assert.equal(modeOf(at.home, codex), 0o600, 'the key of now');
    assert.equal(modeOf(at.home, '.aider.conf.yml'), 0o644, 'no key, so as it was');
  }
);

test('with no home folder to write in, it writes nothing', async () => {
  const at = newHome();
  for (const home of ['', 'here']) {
    const { code, output } = await cli(at, ['--all'], { env: { AIGROW_API_KEY: KEY, HOME: home } });
    assert.equal(code, 1, output);
    assert.match(output, /home folder/);
  }
  assert.deepEqual(filesOf(at.home), {});
  assert.deepEqual(site.asked, []);
});

test('a key the site repeats in its answer is not shown whole', async () => {
  for (const status of [401, 403, 500]) {
    const message = `Key ${KEY} is not known. ${'x'.repeat(350)} ${KEY}`;
    site.answers['/v1/balance'] = [status, { error: { message } }];
    const { output } = await connectAll(newHome({}, ['claude']));
    assert.match(output, /Key ag_Test\.\.\.\S{4} is not known/);
    assert.ok(!output.includes(KEY.slice(0, 20)), output);
  }
});

test('the key comes from the input, and never from the command', async () => {
  const at = newHome({}, ['claude']);
  const { code, output } = await cli(at, ['--key-stdin', '--all'], { input: `${KEY}\n` });
  assert.equal(code, 0, output);
  for (const words of [[KEY], ['--key', KEY], [`--key=${KEY}`]]) {
    const wrong = await cli(newHome(), words);
    assert.equal(wrong.code, 2);
    assert.match(wrong.output, /do not write the key in the command/);
    assert.ok(!wrong.output.includes(KEY));
  }
});

test('with nobody to ask it stops and says what to add', async () => {
  assert.match((await cli(newHome(), [], ALL)).output, /add --all, or --tools with a list/);
  assert.match((await cli(newHome(), ['--all'])).output, /pipe it in with --key-stdin/);
  assert.match((await cli(newHome(), ['--tools', 'vim'])).output, /--tools takes one or more of/);
});

test('with no tool here it gives the values any tool asks for', async () => {
  const at = newHome({ '.cursor/x': '' }, []);
  const { code, output } = await cli(at, []);
  assert.equal(code, 1);
  assert.match(output, /Found none of the tools it can connect: Claude Code, .* and Continue\./);
  assert.match(output, /Base URL, OpenAI format +http:\S+\/v1\n/);
  assert.match(output, /Cursor has no settings file for this/);
});

test('check: every tool that is connected, with one question for each key', async () => {
  const at = newHome();
  await connectAll(at);
  site.asked = [];
  const { code, output } = await cli(at, ['check'], { env: { AIGROW_API_KEY: KEY } });
  assert.equal(code, 0, output);
  for (const { name } of TOOLS) assert.match(output, new RegExp(`${name} +connected`), name);
  assert.match(output, /Key ag_Test\.\.\.\S{4}: works, \$12\.50 of credit left/);
  assert.equal(site.asked.filter(({ at: path }) => path === '/v1/balance').length, 1);
  assert.ok(!output.includes(KEY));
});

test('check: a deleted key, a missing one, a model no longer sold, another address', async () => {
  const at = newHome({}, ['claude', 'codex', 'cline', 'aider']);
  await connectAll(at);
  const edit = (file, from, to) =>
    fs.writeFileSync(path.join(at.home, file), read(at.home, file).replaceAll(from, to));
  edit('.claude/settings.json', KEY, OTHER_KEY);
  fs.rmSync(path.join(at.home, '.config/aigrow-cli/key'));
  edit('.cline/data/settings/providers.json', 'claude-opus-5.6', 'claude-opus-3');
  const theirs = 'sk-somebody-elses-key';
  fs.writeFileSync(
    path.join(at.home, '.aider.conf.yml'),
    `openai-api-base: https://another.example/v1\nopenai-api-key: ${theirs}\n`
  );
  site.asked = [];
  const { code, output } = await cli(at, ['check']);
  assert.equal(code, 1);
  assert.match(output, /Claude Code {2}connected, but its key does not work, see below/);
  assert.match(output, /Key \S+: AIGROW does not accept this key/);
  assert.match(
    output,
    /Make a new one at \S+, then run:\n {2}cd ~\n {2}npx \S+ https:\/\/aigrow\.gg\/aigrow-\S+\.tgz\n/
  );
  assert.match(output, /Codex CLI {4}connected, but its key file is missing/);
  assert.match(output, /Cline CLI {4}connected, but AIGROW does not sell .* claude-opus-3\./);
  assert.match(output, /Aider {8}not connected: it is set to another\.example/);
  assert.ok(!site.asked.some(({ key }) => key === theirs), 'a key of another site stays here');
});

test('check: an address that only begins like ours, a broken one, and a model by its short name', async () => {
  const claude = (env) => ({ '.claude/settings.json': JSON.stringify({ env }) });
  const ours = { ANTHROPIC_BASE_URL: site.address, ANTHROPIC_AUTH_TOKEN: KEY };
  const looked = async (env) => (await cli(newHome(claude(env), ['claude']), ['check'])).output;
  for (const [address, words] of [
    [`${site.address}.another.example`, /not connected: it is set to another address/],
    [
      'http://aigrow.gg.another.example',
      /not connected: it is set to aigrow\.gg\.another\.example/,
    ],
    ['http://', /not connected: it is set to another address/],
  ])
    assert.match(await looked({ ...ours, ANTHROPIC_BASE_URL: address }), words);
  assert.ok(!site.asked.some(({ key }) => key), 'none of these keys is sent');
  assert.match(await looked({ ...ours, ANTHROPIC_MODEL: 'opus' }), /Claude Code {2}connected\n/);
  assert.match(await looked({ ...ours, ANTHROPIC_MODEL: 'claude-opus-5-6[1m]' }), /connected\n/);
});

test('check: settings that are right but that something else overrules', async () => {
  const at = newHome({}, ['claude', 'codex', 'gemini']);
  await connectAll(at);
  const look = async (env = {}) => (await cli(at, ['check'], { env })).output;

  // From the shell.
  for (const name of ['CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX']) {
    assert.match(
      await look({ [name]: '1' }),
      new RegExp(`Claude Code {2}connected, but ${name} is set`)
    );
    assert.match(await look({ [name]: '0' }), /Claude Code {2}connected\n/);
  }
  assert.match(
    await look({ GEMINI_API_KEY: 'another' }),
    /Gemini CLI {3}connected, but GEMINI_API_KEY is set in your shell/
  );
  assert.match(await look({ GEMINI_API_KEY: KEY }), /Gemini CLI {3}connected\n/);

  // From the settings themselves.
  const edit = (file, from, to) =>
    fs.writeFileSync(path.join(at.home, file), read(at.home, file).replace(from, to));
  edit('.claude/settings.json', '"env": {', '"env": { "CLAUDE_CODE_USE_VERTEX": "true",');
  assert.match(await look(), /Claude Code {2}connected, but CLAUDE_CODE_USE_VERTEX is set/);
  const codex = path.join(at.home, '.codex/config.toml');
  fs.appendFileSync(
    codex,
    'profile = "work"\n\n[profiles.work]\nmodel_provider = "openai"\n\n[profiles.home]\nmodel = "x-1"\n'
  );
  const { code, output } = await cli(at, ['check']);
  assert.equal(code, 1);
  assert.match(output, /Codex CLI {4}connected, but its profile "work" uses openai/);
  edit('.codex/config.toml', 'profile = "work"', 'profile = "home"');
  assert.match(await look(), /Codex CLI {4}connected, but AIGROW does not sell .* x-1\./);
});

test('check: a key of Google in the shell is no fault when Gemini CLI is not connected', async () => {
  const at = newHome({}, ['gemini']);
  const { output } = await cli(at, ['check'], { env: { GEMINI_API_KEY: 'theirs' } });
  assert.match(output, /Gemini CLI {2}not connected\n/);
  const { output: refused } = await cli(at, ['--all'], {
    env: { AIGROW_API_KEY: KEY, GEMINI_API_KEY: 'theirs' },
  });
  assert.match(refused, /NOT CONNECTED\. GEMINI_API_KEY is set in your shell/);
});

test('it asks one address, by its own name, and tells it nothing but the key', async () => {
  const at = newHome({}, ['claude']);
  await connectAll(at);
  const paths = site.asked.map((request) => request.at);
  assert.deepEqual(paths, ['/v1/balance', '/v1/models', '/v1/chat/completions', '/v1/usage']);
  for (const { agent } of site.asked) assert.match(agent, /^aigrow-cli\/\d+\.\d+\.\d+$/);
  const bodies = site.asked.map(({ body }) => body).filter(Boolean);
  assert.deepEqual(JSON.parse(bodies[0]), {
    model: 'gpt-6-luna',
    max_tokens: 200,
    messages: [{ role: 'user', content: 'Reply with one word: ready' }],
  });
  const source = fs
    .readdirSync(new URL('../src/', import.meta.url))
    .map((file) => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'))
    .join('\n');
  const hosts = [...source.matchAll(/https?:\/\/([\w.-]+)/g)].map(([, host]) => host);
  assert.deepEqual([...new Set(hosts)].sort(), ['aigrow.gg', 'aigrow.gg.another.site']);
  const imports = [...source.matchAll(/from '([^']+)'/g)].map(([, name]) => name);
  assert.ok(
    imports.every((name) => /^(node:|\.\/)/.test(name)),
    'nothing but Node itself'
  );
});
