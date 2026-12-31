/* What `undo` needs: the key, each file that was changed with what was put in
   it, and the copies of those files. It is one folder of ours, for the owner
   alone: ~/.config/aigrow-cli, or %LOCALAPPDATA%\aigrow-cli on Windows. */
import fs from 'node:fs';
import { keepCopy, makeFolderOf, writeWhole } from './files.js';
import { Refusal } from './refusal.js';

export function openState(computer) {
  const file = computer.join(computer.own, 'state.json');
  const keyFile = computer.join(computer.own, 'key');
  const ignore = computer.join(computer.own, '.gitignore');
  const copies = computer.join(computer.own, 'copies');

  let kept = { version: 1, files: {}, folders: [] };
  if (fs.existsSync(file)) {
    try {
      kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      throw new Refusal(`${computer.short(file)}, the list of what was changed, cannot be read`);
    }
  }

  /** Makes the folders above a file and remembers which were missing. */
  const makeFolder = (at) => {
    kept.folders.push(...makeFolderOf(computer, at));
  };
  /** Takes away the folders we made that nobody uses. Several files share
   *  them, so each time all are tried, the innermost first. */
  const dropFolders = () => {
    kept.folders = kept.folders
      .sort((a, b) => b.length - a.length)
      .filter((folder) => {
        try {
          fs.rmdirSync(folder);
          return false;
        } catch (error) {
          return error.code !== 'ENOENT';
        }
      });
  };
  const write = (at, content) => {
    makeFolder(at);
    writeWhole(at, content);
  };
  const save = () => {
    makeFolder(file); // before the list of folders is written down
    write(file, `${JSON.stringify(kept, null, 2)}\n`);
  };

  return {
    /** By the path of the file: { tool, real, backup, later, mode, members or
     *  block or whole, last, alone }. */
    files: kept.files,
    /** The Windows variable as it was: { before }, or undefined. */
    get variable() {
      return kept.variable;
    },
    set variable(value) {
      kept.variable = value;
    },
    keyFile,
    /** The files of our own in this folder. */
    own: [ignore, keyFile, file],
    readKey: () => {
      try {
        return fs.readFileSync(keyFile, 'utf8').trim();
      } catch {
        return '';
      }
    },
    saveKey: (key) => {
      try {
        // First, for whoever keeps ~/.config, or all of the home, in git.
        write(ignore, '*\n');
        write(keyFile, key);
        save();
      } catch (error) {
        throw new Refusal(`${computer.short(computer.own)} could not be written (${error.code})`);
      }
    },
    /** A dated copy of a settings file: claude-code.settings.json.2026-... */
    keepCopy: (tool, settings, bytes) => {
      const name = computer.basename(settings).replace(/^\./, '');
      const copy = computer.join(copies, `${tool}.${name}`);
      makeFolder(copy);
      return keepCopy(copy, bytes);
    },
    makeFolder,
    dropFolders,
    save,
    /** Once nothing is changed any more, nothing of ours stays. What does stay
     *  is the owner's: the copies undo has left, or a file they have changed.
     *  Either can hold a key, so git goes on ignoring the folder until it is
     *  empty. Gives back the names of what is left. */
    close: () => {
      for (const at of [keyFile, file]) fs.rmSync(at, { force: true });
      dropFolders();
      const left = computer
        .list(computer.own)
        .filter((name) => computer.join(computer.own, name) !== ignore);
      if (left.length === 0) {
        fs.rmSync(ignore, { force: true });
        dropFolders();
      }
      return left;
    },
  };
}
