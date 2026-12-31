/* A settings file from its first copy to its undo. What will be written is
   worked out for all the files of a tool before any of them changes, so a file
   that cannot be edited leaves the others as they were. */
import fs from 'node:fs';
import { addBlock, dropBlock, isOnlyOurs } from './block.js';
import { dropParts, gitWouldTakeIt, modeFor, readSettings, sumOf, writeWhole } from './files.js';
import { compact, dropMember, parse, setMember, valueAt } from './json.js';
import { holdsKey, judge, masked } from './ours.js';
import { Refusal } from './refusal.js';
import { TOOLS } from './tools.js';

function edited(edit, text) {
  if (edit.whole !== undefined) return edit.whole;
  if (edit.block) return addBlock(text, edit.block);
  // From the last, since each one goes in front of the others.
  return edit.members.reduceRight(
    (left, [steps, value]) => setMember(left, steps, JSON.stringify(value, null, 2)),
    text
  );
}

/** The file an edit is for: the second of two names when only that is there. */
export function fileOf(computer, { file, orElse }) {
  const second = orElse && !computer.exists(file) && computer.exists(orElse);
  return computer.resolve(second ? orElse : file);
}

/** Whether the setup script of the site keeps a copy of this file, for an undo
 *  of its own. That copy is named by the path, with % for each slash. */
export function scriptHas(computer, file) {
  const flat = (name) => name.replace(/[\\/:%]+/g, '%');
  return computer
    .list(computer.join(computer.scripts, 'backup'))
    .some((name) => flat(name.replace(/\.none$/, '')) === flat(file));
}

/** What one edit would do to its file. Writes nothing. */
export function prepare(computer, edit, { key, inRepo = false }) {
  const file = fileOf(computer, edit);
  try {
    if (scriptHas(computer, file))
      throw new Refusal(
        'the setup script of aigrow.gg wrote it earlier. Put that back first, with --undo, then run this again'
      );
    const now = readSettings(computer, file);
    const after = edited(edit, now.text);
    const withKey = after.includes(key);
    if (withKey && !inRepo && gitWouldTakeIt(computer, now.real))
      throw new Refusal(
        'it is in a git repository, and your key would be in it. Have git ignore it, or add --in-repo'
      );
    return { ...now, edit, after, wanted: modeFor(now.mode, withKey) };
  } catch (error) {
    if (error instanceof Refusal) error.file = file;
    throw error;
  }
}

/** What the undo of this edit has to take out, with that of an earlier run. */
function recipeOf(edit, earlier, key) {
  if (edit.whole !== undefined) return { whole: masked(edit.whole, key) };
  if (edit.block) return { block: masked(edit.block, key) };
  const all = [...(earlier?.members ?? []), ...masked(edit.members, key)];
  return { members: [...new Map(all.map((each) => [JSON.stringify(each[0]), each])).values()] };
}

/** Writes a prepared change, after a copy of what was there. Gives back the
 *  copy and a way to take this one change back. */
export function commit(computer, state, tool, change, key) {
  const { file, real, bytes, text, mode, after, wanted, edit } = change;
  if (bytes !== null && text === after && wanted === mode) return { file, same: true, revert() {} };

  const earlier = state.files[file];
  // Between two runs the tool itself, or its owner, may have changed the file.
  const changedSince = earlier && bytes !== null && sumOf(bytes) !== earlier.last;
  let copy = null;
  const forget = () => {
    if (earlier) state.files[file] = earlier;
    else delete state.files[file];
    state.save(); // before the copy goes: a list that names it may still need it
    if (copy) fs.rmSync(copy, { force: true });
    state.dropFolders();
  };
  const revert = () => {
    if (bytes !== null) writeWhole(real, bytes, mode);
    else fs.rmSync(real, { force: true });
    forget();
  };
  try {
    state.makeFolder(real);
    if (bytes !== null && (!earlier || changedSince)) copy = state.keepCopy(tool, file, bytes);
    state.files[file] = {
      tool,
      real,
      backup: earlier ? earlier.backup : copy,
      later: [...(earlier?.later ?? []), ...(earlier && copy ? [copy] : [])],
      mode: earlier ? earlier.mode : mode,
      ...recipeOf(edit, earlier, key),
      last: sumOf(Buffer.from(after)),
      alone: earlier ? earlier.alone && !changedSince : true,
    };
    state.save();
    writeWhole(real, after, wanted);
  } catch (error) {
    // The file itself is as it was: writeWhole changes it in one move or not
    // at all.
    try {
      forget();
    } catch {
      // A full disk. The list then names a change that is not there, which
      // `undo` finds and drops.
    }
    const refusal = new Refusal(`it could not be written (${error.code ?? error.message})`);
    refusal.file = file;
    throw refusal;
  }
  return { file, copy, revert };
}

/** Takes away what runs that were killed left half written, in every place
 *  this tool writes. */
export function sweep({ computer, state, address }) {
  const asked = { api: address, key: '', keyFile: state.keyFile };
  const edits = TOOLS.flatMap((tool) => tool.edits(computer, asked));
  const files = edits.map((edit) => fileOf(computer, edit));
  for (const file of new Set([...files, ...Object.keys(state.files), ...state.own]))
    dropParts(computer, file);
}

/** The JSON text without the members that are still ours, and the owner's own
 *  back in their place. */
function withoutMembers(text, members, original, isOurs) {
  let left = text;
  for (const [steps, value] of members) {
    const now = valueAt(left, steps);
    if (now === undefined || !isOurs(compact(now), JSON.stringify(value))) continue;
    const before = valueAt(original, steps);
    left = before === undefined ? dropMember(left, steps) : setMember(left, steps, before);
    // What had to be opened for our member goes when nothing else is in it.
    for (let up = steps.slice(0, -1); up.length; up = up.slice(0, -1)) {
      const empty = /^(\{\s*\}|\[\s*\])$/.test(valueAt(left, up) ?? '');
      if (!empty || valueAt(original, up) !== undefined) break;
      left = dropMember(left, up);
    }
  }
  return left;
}

/** The text of a file others have changed since, without what is ours in it,
 *  and whether anything else is left. */
function withoutOurs({ whole, block, members }, text, original, isOurs) {
  if (whole !== undefined) {
    if (!isOurs(text, whole)) return { left: text, empty: false };
    return { left: original ?? '', empty: original === null };
  }
  if (block) {
    const left = dropBlock(text, block, original ?? '', isOurs);
    return { left, empty: isOnlyOurs(left, block) };
  }
  const left = withoutMembers(text, members, original ?? '', isOurs);
  return { left, empty: Object.keys(parse(left)).length === 0 };
}

/** Puts one file back. `how` is 'back' when it is as it was before the first
 *  run, byte for byte, and 'lines' when others changed it since, so only our
 *  part of it went. `copies` are those that stay. */
export function undoFile(computer, state, file, key) {
  if (scriptHas(computer, file))
    throw new Refusal(
      'the setup script of aigrow.gg changed it after this tool did, and its undo has to come first'
    );
  const entry = state.files[file];
  const { tool, real, backup, later, mode } = entry;
  const lost = backup !== null && !computer.exists(backup);
  const original = backup === null || lost ? null : fs.readFileSync(backup);
  const now = { ...readSettings(computer, real), file };
  const untouched =
    now.bytes === null ||
    original?.equals(now.bytes) || // an undo that was stopped half way
    (entry.alone && sumOf(now.bytes) === entry.last);
  const copies = later.filter(computer.exists);

  let how = 'back';
  let result = original;
  if (lost && now.bytes === null) result = null;
  else if (lost || !untouched) {
    const judged = judge(key);
    const was = original?.toString('utf8') ?? null;
    const { left, empty } = withoutOurs(entry, now.text, was, judged.isOurs);
    result = backup === null && empty ? null : Buffer.from(left);
    const isBack = original === null ? result === null && !lost : result?.equals(original);
    if (!isBack) how = 'lines';
    // Something of ours that others had added to goes with their part of it.
    if (!judged.exact) copies.push(state.keepCopy(tool, file, now.bytes));
  }

  const stillHasKey = result !== null && holdsKey(result.toString('utf8'), key);
  if (result === null) {
    fs.rmSync(real, { force: true });
    state.dropFolders();
  } else {
    state.makeFolder(real);
    writeWhole(real, result, modeFor(mode ?? now.mode, stillHasKey));
  }

  // The list first and the copy after it: stopped in between, the next undo
  // finds a copy too many and never one too few.
  delete state.files[file];
  try {
    state.save();
  } catch (error) {
    state.files[file] = entry;
    throw new Refusal(
      `it is put back, but the list of what was changed could not be saved (${error.code ?? error.message}). Run this again`
    );
  }
  if (backup && !lost) {
    try {
      if (how === 'back') fs.rmSync(backup);
      else copies.unshift(backup);
    } catch {
      copies.unshift(backup);
    }
  }
  return { how, lost, copies, stillHasKey };
}
