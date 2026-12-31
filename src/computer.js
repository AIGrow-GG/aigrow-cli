/* What the tool needs to know about the computer it runs on. Every other
   module asks this object, so a test can stand in for any system. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Refusal } from './refusal.js';

const statOf = (at) => fs.statSync(at, { throwIfNoEntry: false });

function homeOf() {
  try {
    return os.homedir();
  } catch {
    return '';
  }
}

export function thisComputer({
  platform = process.platform,
  env = process.env,
  home = homeOf(),
} = {}) {
  const windows = platform === 'win32';
  const p = windows ? path.win32 : path.posix;
  // From an empty one every path would lead into the current folder.
  if (!p.isAbsolute(home))
    throw new Refusal(
      `it does not know your home folder: ${windows ? 'USERPROFILE' : 'HOME'} is "${home}"`
    );
  const inHome = (...parts) => p.join(home, ...parts);

  // Most of the coding tools keep to ~/.config on Windows too. Goose and Zed
  // use %APPDATA%.
  const xdg = env.XDG_CONFIG_HOME;
  const config = !windows && xdg && p.isAbsolute(xdg) ? xdg : inHome('.config');
  const appData = env.APPDATA || inHome('AppData', 'Roaming');
  const localAppData = env.LOCALAPPDATA || inHome('AppData', 'Local');
  const programs = windows ? localAppData : config;

  const runs = (file) => {
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  const folders = (env.PATH ?? env.Path ?? '').split(p.delimiter).filter((at) => p.isAbsolute(at));
  const endings = windows ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';') : [''];
  /** The whole path of a command, looked for on the PATH alone: Windows would
   *  otherwise take one of that name from the current folder first. */
  const find = (name) =>
    folders.flatMap((at) => endings.map((ending) => p.join(at, name + ending))).find(runs);

  return {
    windows,
    env,
    home,
    config,
    appData,
    localAppData,
    /** Where this tool keeps the key and the list of files it changed. */
    own: p.join(programs, 'aigrow-cli'),
    /** Where https://aigrow.gg/setup.sh and setup.ps1 keep theirs. */
    scripts: p.join(programs, 'aigrow'),
    join: p.join,
    dirname: p.dirname,
    basename: p.basename,
    resolve: p.resolve,
    inHome,
    find,
    has: (name) => find(name) !== undefined,
    runs,
    exists: (at) => statOf(at) !== undefined,
    isDirectory: (at) => statOf(at)?.isDirectory() ?? false,
    list: (at) => {
      try {
        return fs.readdirSync(at);
      } catch {
        return [];
      }
    },
    /** A path as a person writes it. */
    short: (file) => {
      const inside = p.relative(home, file);
      const isInside = inside && !inside.startsWith('..') && !p.isAbsolute(inside);
      return isInside ? `~${p.sep}${inside}` : file;
    },
  };
}
