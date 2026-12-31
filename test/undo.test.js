/* What undo must never lose: the owner's own values, their later changes, and
   the copies, whatever else ran or stopped in between. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import {
  KEY,
  OTHER_KEY,
  OWN,
  copiesIn,
  filesOf,
  newHome,
  read,
  run,
  startSite,
} from './helpers.js';

const site = await startSite();
beforeEach(() => Object.assign(site, { asked: [], answers: {}, credit: 12.5 }));

const POSIX = process.platform !== 'win32';
const isRoot = process.getuid?.() === 0;
const CLAUDE = path.join('.claude', 'settings.json');
const MINE = '{\n  "env": {\n    "ANTHROPIC_API_KEY": "mine",\n    "EDITOR": "vim"\n  }\n}\n';

const cli = (at, words, options) => run(site.address, at, words, options);
const connect = async (at, key = KEY) => {
  const { code, output } = await cli(at, ['--all', '--no-test'], { env: { AIGROW_API_KEY: key } });
  assert.equal(code, 0, output);
};
const undo = (at) => cli(at, ['undo']);
/** The owner, or the tool itself, changes a file. */
const change = (at, file, ...pairs) => {
  let text = read(at.home, file);
  for (const [from, to] of pairs) {
    assert.ok(text.includes(from), `${file} has ${from}`);
    text = text.replaceAll(from, to);
  }
  fs.writeFileSync(path.join(at.home, file), text);
};
const claudeEnv = (at) => JSON.parse(read(at.home, CLAUDE)).env;

test('a file the script of the site changed afterwards waits for the undo of the script', async () => {
  const at = newHome({ [CLAUDE]: MINE }, ['claude']);
  await connect(at);
  const connected = read(at.home, CLAUDE);

  // What setup.sh does: a copy of the file as it finds it, then its own lines.
  const scripts = path.join(at.home, path.dirname(OWN), 'aigrow', 'backup');
  const copy = path.join(scripts, path.join(at.home, CLAUDE).replace(/[\\/:]/g, '%'));
  fs.mkdirSync(scripts, { recursive: true });
  fs.writeFileSync(copy, connected);
  change(at, CLAUDE, ['claude-opus-5.5', 'claude-opus-5']);
  const after = read(at.home, CLAUDE);

  const early = await undo(at);
  assert.equal(early.code, 1, early.output);
  assert.match(early.output, /NOT DONE {2}\S+settings\.json: .*script of aigrow\.gg/);
  assert.match(early.output, /--undo|-Undo/, 'it says how to run that one');
  assert.equal(read(at.home, CLAUDE), after, 'the file is as it was');
  assert.equal(copiesIn(at.home).length, 1, 'and so is our copy');

  // The undo of the script puts back what it found and drops its copy.
  fs.writeFileSync(path.join(at.home, CLAUDE), connected);
  fs.rmSync(copy);
  const late = await undo(at);
  assert.equal(late.code, 0, late.output);
  assert.deepEqual(filesOf(at.home), { [CLAUDE]: MINE });
});

test(
  'an undo that cannot save its list loses nothing, and the next one ends it',
  { skip: !POSIX || isRoot },
  async () => {
    const at = newHome({ [CLAUDE]: MINE }, ['claude']);
    await connect(at);
    fs.chmodSync(path.join(at.home, OWN), 0o500);
    const stopped = await undo(at);
    assert.equal(stopped.code, 1, stopped.output);
    assert.doesNotMatch(stopped.output, /TypeError|\n\s+at /);
    assert.match(stopped.output, /NOT DONE {2}\S+settings\.json/);
    assert.equal(copiesIn(at.home).length, 1, 'the copy is still there');

    fs.chmodSync(path.join(at.home, OWN), 0o700);
    const again = await undo(at);
    assert.equal(again.code, 0, again.output);
    assert.deepEqual(filesOf(at.home), { [CLAUDE]: MINE });
  }
);

test('a setting pointed at another provider since stays, and the rest of ours goes', async () => {
  const at = newHome({ [CLAUDE]: MINE }, ['claude']);
  await connect(at);
  change(at, CLAUDE, [site.address, 'https://another.example'], [KEY, 'their-token']);
  const { code, output } = await undo(at);
  assert.equal(code, 0, output);
  assert.deepEqual(claudeEnv(at), {
    ANTHROPIC_BASE_URL: 'https://another.example',
    ANTHROPIC_AUTH_TOKEN: 'their-token',
    ANTHROPIC_API_KEY: 'mine',
    EDITOR: 'vim',
  });
  assert.equal(copiesIn(at.home).length, 1, 'the first copy stays');
});

test('a setting taken out by its owner does not come back', async () => {
  const at = newHome({ [CLAUDE]: MINE }, ['claude']);
  await connect(at);
  const settings = JSON.parse(read(at.home, CLAUDE));
  delete settings.env.ANTHROPIC_API_KEY;
  fs.writeFileSync(path.join(at.home, CLAUDE), JSON.stringify(settings));
  assert.equal((await undo(at)).code, 0);
  assert.deepEqual(claudeEnv(at), { EDITOR: 'vim' });
});

test('copies made later stay as well, and undo names each of them', async () => {
  const at = newHome({ [CLAUDE]: MINE }, ['claude']);
  await connect(at);
  change(at, CLAUDE, [site.address, 'https://another.example'], [KEY, 'their-token']);
  await connect(at);
  assert.equal(claudeEnv(at).ANTHROPIC_BASE_URL, site.address);

  const { code, output } = await undo(at);
  assert.equal(code, 0, output);
  assert.equal(read(at.home, CLAUDE), MINE);
  const left = copiesIn(at.home);
  assert.ok(
    left.some((copy) => read(at.home, copy).includes('their-token')),
    output
  );
  for (const copy of left) assert.ok(output.includes(path.basename(copy)), `names ${copy}`);
});

test('another key of AIGROW typed over ours goes too', async () => {
  const at = newHome({ [CLAUDE]: MINE }, ['claude']);
  await connect(at);
  change(at, CLAUDE, [KEY, OTHER_KEY]);
  assert.equal((await undo(at)).code, 0);
  assert.deepEqual(claudeEnv(at), { ANTHROPIC_API_KEY: 'mine', EDITOR: 'vim' });
});

test('an object of ours the tool or its owner added to is still ours, and a copy is kept', async () => {
  const file = path.join('.cline', 'data', 'settings', 'providers.json');
  const at = newHome({ [file]: '{"version":1,"providers":{}}' }, ['cline']);
  await connect(at);
  const settings = JSON.parse(read(at.home, file));
  settings.providers.anthropic.updatedAt = '2027-01-05T00:00:00.000Z';
  settings.providers.anthropic.settings.effort = 'high';
  fs.writeFileSync(path.join(at.home, file), JSON.stringify(settings));
  const { code, output } = await undo(at);
  assert.equal(code, 0, output);
  assert.deepEqual(JSON.parse(read(at.home, file)), { version: 1, providers: {} });
  assert.ok(copiesIn(at.home).some((copy) => read(at.home, copy).includes('"effort":"high"')));

  // Pointed at another site, it is theirs.
  const other = newHome({ [file]: '{"version":1,"providers":{}}' }, ['cline']);
  await connect(other);
  change(other, file, [`${site.address}/v1`, 'https://another.example'], [KEY, 'their-key']);
  assert.equal((await undo(other)).code, 0);
  const { anthropic } = JSON.parse(read(other.home, file)).providers;
  assert.equal(anthropic.settings.baseUrl, 'https://another.example');
  assert.equal(anthropic.settings.apiKey, 'their-key');
});

test('lines of ours changed since stay in the text files too, once each', async () => {
  const codex = path.join('.codex', 'config.toml');
  const gemini = path.join('.gemini', '.env');
  const aider = '.aider.conf.yml';
  const at = newHome(
    {
      [codex]: 'model = "gpt-6.1-sol"\nmodel_provider = "openai"\nx = 1\n',
      [gemini]: 'GEMINI_API_KEY=old-key\nA=1\n',
      [aider]: 'model: gpt-4o\nweak-model: small\ndark-mode: true\n',
    },
    ['codex', 'gemini', 'aider']
  );
  await connect(at);
  change(at, codex, ['model = "gpt-6.2-sol"', 'model = "gpt-7"']);
  change(at, gemini, [KEY, 'their-key'], [site.address, 'https://another.example']);
  change(at, aider, ['model: anthropic/claude-opus-5.5\nweak', 'model: mine\nweak']);
  const { code, output } = await undo(at);
  assert.equal(code, 0, output);
  assert.equal(read(at.home, codex), 'model = "gpt-7"\nmodel_provider = "openai"\nx = 1\n');
  assert.equal(
    read(at.home, gemini),
    'A=1\nGEMINI_API_KEY=their-key\nGOOGLE_GEMINI_BASE_URL=https://another.example\n'
  );
  assert.equal(read(at.home, aider), 'weak-model: small\ndark-mode: true\nmodel: mine\n');
});

test('a file of ours that was changed since is kept as a copy before it goes', async () => {
  const provider = path.join(
    ...(POSIX ? ['.config', 'goose'] : ['AppData', 'Roaming', 'Block', 'goose', 'config']),
    'custom_providers',
    'aigrow.json'
  );
  const at = newHome({}, ['goose']);
  await connect(at);
  change(at, provider, ['1000000', '555555']);
  const { code, output } = await undo(at);
  assert.equal(code, 0, output);
  assert.ok(!fs.existsSync(path.join(at.home, provider)));
  const [copy] = copiesIn(at.home);
  assert.match(read(at.home, copy), /555555/);
  assert.ok(output.includes(path.basename(copy)));
});

const hasGit = spawnSync('git', ['--version']).status === 0;
test(
  'our folder stays out of git for as long as a file of theirs is in it, and undo says so',
  { skip: !hasGit },
  async () => {
    const at = newHome({}, ['aider']);
    const git = (...words) =>
      spawnSync('git', ['-C', at.home, ...words], { encoding: 'utf8' }).stdout.trim();
    git('init', '-q');
    await connect(at);
    // The owner points the file at another provider, with a key of their own.
    const models = path.join(OWN, 'aider.yml');
    change(at, models, [site.address, 'https://another.example'], [KEY, 'sk-their-own-key']);
    const { code, output } = await undo(at);
    assert.equal(code, 0, output);
    assert.match(read(at.home, models), /sk-their-own-key/, 'it is theirs, so it stays');
    assert.equal(git('status', '--porcelain', '--untracked-files=all'), '');
    assert.match(output, /aider\.yml {2}is not as this tool wrote it, so it is yours/);
    assert.match(output, /Git leaves that folder out/);
    assert.doesNotMatch(output, /Done\./);
    assert.ok(!output.includes('sk-their-own-key'));

    // Once they have taken it away, nothing of the folder is left.
    fs.rmSync(path.join(at.home, models));
    await connect(at);
    const again = await undo(at);
    assert.match(again.output, /Done\./);
    assert.deepEqual(fs.readdirSync(path.join(at.home, OWN)), []);
  }
);

test('copies stay out of a home that is a git repository', { skip: !hasGit }, async () => {
  const file = path.join('.gemini', '.env');
  const at = newHome({ [file]: 'GEMINI_API_KEY=old-key\nA=1\n', '.gitignore': '.env\n' }, [
    'gemini',
  ]);
  const git = (...words) =>
    spawnSync('git', ['-C', at.home, ...words], { encoding: 'utf8' }).stdout.trim();
  git('init', '-q');
  const untracked = () =>
    git('status', '--porcelain', '--untracked-files=all')
      .split('\n')
      .map((line) => line.slice(3))
      .filter((name) => /old-key|ag_Test/.test(read(at.home, name)));
  await connect(at);
  assert.deepEqual(untracked(), []);

  change(at, file, ['A=1', 'A=2']);
  const { code, output } = await undo(at);
  assert.equal(code, 0, output);
  assert.equal(copiesIn(at.home).length, 1);
  assert.deepEqual(untracked(), [], 'nor once undo has left one behind');
  assert.match(output, /copies {2}has the earlier versions of what has changed since/);
  assert.doesNotMatch(output, /Done\./);
});
