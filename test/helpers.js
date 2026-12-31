/* A stand-in for aigrow.gg on this computer, and homes to throw away. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { TOOLS } from '../src/tools.js';

export const KEY = `ag_${'TestKey-_0123456789abcdefghijklmnopqrstuvwxyz'.slice(0, 43)}`;
export const OTHER_KEY = KEY.replace('TestKey', 'Another');
const WINDOWS = process.platform === 'win32';
/** The folder of the key, the list of changes and the copies, in a home. */
export const OWN = path.join(...(WINDOWS ? ['AppData', 'Local'] : ['.config']), 'aigrow-cli');
/** The command that starts each tool. */
export const COMMANDS = TOOLS.map(({ start }) => start.split(' ')[0]);

const SOLD = [...new Set(TOOLS.flatMap(({ models }) => models)), 'gpt-6-luna'];

/** aigrow.gg as far as this tool asks it. `site.answers` changes what a path
 *  gives; `site.asked` keeps every request. */
export async function startSite() {
  const site = { asked: [], answers: {}, credit: 12.5 };
  const usage = [];
  const known = {
    '/v1/balance': () => [200, { total: null, used: null, remaining: site.credit }],
    '/v1/models': () => [200, { data: SOLD.map((id) => ({ id })) }],
    '/v1/usage': () => [200, { data: usage }],
    '/v1/chat/completions': ({ model }) => {
      if (site.credit <= 0) return [402, { error: { message: 'Balance too low.' } }];
      usage.unshift({ model, cost: 0.0000123, created_at: new Date().toISOString() });
      return [200, { choices: [{ message: { content: 'ready' } }] }];
    },
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const at = req.url.split('?')[0];
    const key = req.headers.authorization?.replace('Bearer ', '');
    site.asked.push({ at, key, agent: req.headers['user-agent'], body });
    const isOpen = at === '/v1/models';
    const [status, json, headers] =
      site.answers[at] ??
      (key === KEY || isOpen
        ? known[at](body && JSON.parse(body))
        : [401, { error: { message: 'Invalid or revoked API key.' } }]);
    res.writeHead(status, { 'content-type': 'application/json', ...headers });
    res.end(JSON.stringify(json));
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  site.address = `http://127.0.0.1:${server.address().port}`;
  after(() => server.close());
  return site;
}

/** A home with these files in it, and these commands on its PATH. */
export function newHome(files = {}, commands = COMMANDS) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aigrow-test-')));
  after(() => {
    // A folder a test closed would keep the rest from going.
    for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true }))
      if (entry.isDirectory()) fs.chmodSync(path.join(entry.parentPath, entry.name), 0o700);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(home);
  fs.mkdirSync(bin);
  for (const command of commands)
    fs.writeFileSync(path.join(bin, command + (WINDOWS ? '.cmd' : '')), '#!/bin/sh\n', {
      mode: 0o755,
    });
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true });
    fs.writeFileSync(path.join(home, file), text);
  }
  return { root, home, bin };
}

export const read = (home, file) => fs.readFileSync(path.join(home, file), 'utf8');

/** Every file of a home by its path, as text. */
export function filesOf(home) {
  const found = {};
  for (const entry of fs.readdirSync(home, { recursive: true, withFileTypes: true })) {
    const at = path.join(entry.parentPath, entry.name);
    if (entry.isFile()) found[path.relative(home, at)] = fs.readFileSync(at, 'utf8');
  }
  return found;
}

/** The copies kept of settings files. */
export const copiesIn = (home) =>
  Object.keys(filesOf(home)).filter((file) => file.startsWith(path.join(OWN, 'copies')));

const RUN = path.join(import.meta.dirname, 'run.js');

/** The lines that start npx wherever their reader happens to stand: in a
 *  stranger's project that can run its code. Each needs `cd ~` right above. */
export const unguarded = (text) =>
  text.split('\n').filter((line, i, all) => /\bnpx +-/.test(line) && all[i - 1]?.trim() !== 'cd ~');

/** What a program finds in its environment, with this home and nothing of the
 *  real one. */
const systemOf = (home, bin) =>
  WINDOWS
    ? {
        SystemRoot: process.env.SystemRoot,
        PATHEXT: process.env.PATHEXT,
        PATH: `${bin};${process.env.PATH ?? process.env.Path}`,
        USERPROFILE: home,
        APPDATA: path.join(home, 'AppData', 'Roaming'),
        LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
      }
    : { HOME: home, PATH: `${bin}:/usr/bin:/bin` };

/** Runs the command in a home and gives back its exit code and its words, none
 *  of which may give the npx line alone. */
export function run(address, { home, bin }, words, { env = {}, input = '' } = {}) {
  const child = spawn(process.execPath, [RUN, address, ...words], {
    cwd: home,
    env: { ...systemOf(home, bin), ...env },
  });
  child.stdin.on('error', () => {}); // it can end before it reads
  child.stdin.end(input);
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return new Promise((resolve, reject) =>
    child.on('close', (code) => {
      const bare = unguarded(output);
      if (bare.length) reject(new Error(`npx without cd ~ above it: ${bare.join(' | ')}`));
      else resolve({ code, output });
    })
  );
}
