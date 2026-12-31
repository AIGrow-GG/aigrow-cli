/* Settings files read and written: through links, whole or not at all, and
   for their owner alone once the key is in them. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { Refusal } from './refusal.js';

/** Read and write for the owner, nothing for anybody else. */
export const OWNER_ONLY = 0o600;

export const sumOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** Where a path really leads, so that a linked settings file stays a link. */
function realPath(computer, file) {
  try {
    return fs.realpathSync(file);
  } catch (error) {
    if (error.code === 'ELOOP') throw new Refusal('it is a link that leads round in a circle');
    if (error.code !== 'ENOENT') throw new Refusal('it cannot be reached');
  }
  if (fs.lstatSync(file, { throwIfNoEntry: false }))
    throw new Refusal('it is a link that leads nowhere');
  const folder = computer.dirname(file);
  return folder === file
    ? file
    : computer.join(realPath(computer, folder), computer.basename(file));
}

function decoded(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Refusal('it is not saved as UTF-8 text');
  }
}

/** A settings file as it is now. One that is not there yet has no bytes. */
export function readSettings(computer, file) {
  const real = realPath(computer, file);
  const stat = fs.statSync(real, { throwIfNoEntry: false });
  if (!stat) return { file, real, bytes: null, text: '', mode: null };
  if (!stat.isFile()) throw new Refusal('it is not a file');
  try {
    fs.accessSync(real, fs.constants.R_OK | fs.constants.W_OK);
  } catch {
    throw new Refusal('it is read-only for you');
  }
  const bytes = fs.readFileSync(real);
  return { file, real, bytes, text: decoded(bytes), mode: stat.mode & 0o777 };
}

/** The mode a file is left with: nobody but its owner reads the key. */
export const modeFor = (mode, holdsKey) =>
  mode === null || holdsKey ? OWNER_ONLY & (mode ?? OWNER_ONLY) : mode;

/** Makes the folders above a file, for the owner alone, and says which were
 *  missing, the innermost first. */
export function makeFolderOf(computer, file) {
  const missing = [];
  let folder = computer.dirname(file);
  for (; !fs.existsSync(folder); folder = computer.dirname(folder)) missing.push(folder);
  if (missing.length) fs.mkdirSync(missing[0], { recursive: true, mode: 0o700 });
  return missing;
}

/** A new file, on the disk itself before anything else counts on it. */
function writeNew(file, content, mode = OWNER_ONLY) {
  const handle = fs.openSync(file, 'wx', OWNER_ONLY);
  try {
    fs.writeFileSync(handle, content);
    fs.fchmodSync(handle, mode);
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
}

/** Puts a file in place in one move: whoever reads it meanwhile, or a stop
 *  half way, finds the old one whole. */
export function writeWhole(file, content, mode = OWNER_ONLY) {
  const part = `${file}.aigrow-${process.pid}.part`;
  try {
    writeNew(part, content, mode);
    try {
      fs.renameSync(part, file);
    } catch (error) {
      // Windows does not replace a file another program has open.
      if (process.platform !== 'win32') throw error;
      fs.writeFileSync(file, content);
    }
  } finally {
    fs.rmSync(part, { force: true });
  }
}

/** Whether the run that began a half written file may still be at it. A write
 *  takes no minute, and the number of an old run can be another program's. */
function isAtWork(pid, part) {
  if (Date.now() - fs.statSync(part).mtimeMs > 60_000) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Takes away what a run that was killed left half written of this file: the
 *  key can be in it. */
export function dropParts(computer, file) {
  try {
    const real = realPath(computer, file);
    const [folder, begins] = [computer.dirname(real), `${computer.basename(real)}.aigrow-`];
    for (const name of computer.list(folder)) {
      const pid = name.startsWith(begins) && /^(\d+)\.part$/.exec(name.slice(begins.length))?.[1];
      const part = computer.join(folder, name);
      if (pid && !isAtWork(Number(pid), part)) fs.rmSync(part, { force: true });
    }
  } catch {
    // A file that cannot be reached is left alone by whatever comes next, too.
  }
}

const two = (number) => String(number).padStart(2, '0');
/** 2026-12-31-093005, in the computer's own time. */
const stamp = (d) =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-` +
  `${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;

/** Keeps a dated copy under this name and says where. It is for the owner
 *  alone: settings often hold keys. */
export function keepCopy(name, bytes, now = new Date()) {
  for (let i = 1; ; i++) {
    const copy = `${name}.${stamp(now)}${i > 1 ? `-${i}` : ''}.bak`;
    try {
      writeNew(copy, bytes);
      return copy;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

/** Whether this folder or one above it has a .git, be it a folder or a file. */
function isUnderGit(computer, folder) {
  for (let at = folder; ; at = computer.dirname(at)) {
    if (fs.lstatSync(computer.join(at, '.git'), { throwIfNoEntry: false })) return true;
    if (at === computer.dirname(at)) return false;
  }
}

/** Whether git tracks this file or would: a key there ends up in a commit. Git
 *  can be missing, broken, or refuse a folder of another owner. None of that is
 *  a no, unless there is no repository around the file to begin with. */
export function gitWouldTakeIt(computer, file) {
  let folder = computer.dirname(file);
  while (!fs.existsSync(folder)) folder = computer.dirname(folder);
  const git = computer.find('git');
  const env = { ...computer.env, LC_ALL: 'C' }; // its words are read below
  const ask = (...words) => spawnSync(git, ['-C', folder, ...words], { encoding: 'utf8', env });

  const inside = git ? ask('rev-parse', '--is-inside-work-tree') : {};
  if (inside.status === 0 && inside.stdout.trim() === 'true') {
    const { status } = ask('check-ignore', '-q', file);
    if (status === 0 || status === 1) return status === 1;
  } else {
    const saysNone = /^fatal: not a git repository \(or any /m.test(inside.stderr ?? '');
    if (saysNone || !isUnderGit(computer, folder)) return false;
  }
  throw new Refusal(
    'it is in a git repository, and without an answer from git your key could end up in a commit. Make `git status` work there, or add --in-repo'
  );
}
