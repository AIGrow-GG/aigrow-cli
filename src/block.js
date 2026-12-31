/* A block of our own lines in a TOML, YAML, .env or shell settings file,
   between two marks. A line of the owner's that would count twice beside ours
   becomes a comment, and comes back when the block goes.

   A block is { format, place, keys, lines, first }:
     format  'toml', 'yaml', 'env' or 'shell'
     place   'top', 'end' or 'models' (the first item of the list `models:`)
     keys    the settings of the owner that ours replace
     lines   what we add
     first   what a file that is new starts with */
import { Refusal } from './refusal.js';
import { COMMAND } from './words.js';

const OPEN = `# >>> AIGROW setup (undo, from your home folder: ${COMMAND} undo)`;
const CLOSE = '# <<< AIGROW setup';
const ASIDE = '#aigrow# ';

const otherwise = () => new Refusal('it is written in a way this tool does not edit');
const isBlank = (line) => /^\s*(#|$)/.test(line);

/* ── The owner's lines that stand in the way ─────────────────────────────── */

const NAME = String.raw`(?:"[^"]*"|'[^']*'|[\w-]+)`;
const DOTTED = String.raw`${NAME}(?:\s*\.\s*${NAME})*`;
const TOML_SETTING = new RegExp(String.raw`^\s*(${DOTTED})\s*=`);
const TOML_TABLE = new RegExp(String.raw`^\s*\[\[?\s*(${DOTTED})\s*\]`);
const TOML_PIECE = /"""|'''|"(?:[^"\\]|\\.)*"|'[^']*'|#|[[\]{}]/g;
const TOML_STRING_END = { '"""': /\\.|"""/g, "'''": /'''/g };

/** "a" . b, as a.b */
const bareName = (dotted) =>
  dotted
    .match(new RegExp(NAME, 'g'))
    .map((part) => part.replace(/^(["'])(.*)\1$/, '$2'))
    .join('.');

/** What is still open at the end of a line: a long string, brackets. */
function tomlOpen(line, { string, depth }) {
  for (let at = 0; ; ) {
    const pattern = string ? TOML_STRING_END[string] : TOML_PIECE;
    pattern.lastIndex = at;
    const piece = pattern.exec(line)?.[0];
    if (piece === undefined || (!string && piece === '#')) return { string, depth };
    at = pattern.lastIndex;
    if (string) string = piece === string ? null : string;
    else if (TOML_STRING_END[piece]) string = piece;
    else if (piece === '[' || piece === '{') depth++;
    else if (piece === ']' || piece === '}') depth--;
  }
}

/** The lines of the settings and tables in `keys`. A setting can go on over
 *  many lines, and a line inside a long string is no setting at all. */
function tomlLines(lines, keys) {
  const taken = (name) => keys.some((key) => name === key || name.startsWith(`${key}.`));
  const found = new Set();
  let open = { string: null, depth: 0 };
  let inTable = false;
  let ours = false;
  lines.forEach((line, i) => {
    if (!open.string && open.depth === 0) {
      const table = TOML_TABLE.exec(line);
      const setting = !inTable && TOML_SETTING.exec(line);
      const named = table ?? setting;
      const name = named && bareName(named[1]);
      // Beside this one our line would be an error, and Codex would not start.
      if (name === 'model_providers') throw otherwise();
      if (name) ours = taken(name);
      else if (!inTable) ours = false;
      inTable ||= Boolean(table);
    }
    if (ours) found.add(i);
    open = tomlOpen(line, open);
  });
  return found;
}

/** The lines of the top-level settings in `keys`, with what is indented under
 *  them. */
function yamlLines(lines, keys) {
  const found = new Set();
  let begun = false;
  let ours = false;
  lines.forEach((line, i) => {
    if (isBlank(line)) return;
    if (/^(---|\.\.\.)\s*$/.test(line)) {
      if (begun) throw otherwise(); // more than one document
      return;
    }
    // A list, a value in brackets or a map set in from the edge.
    if (!begun && !/^[^\s[{&!*|>%-].*:(\s|$)/.test(line)) throw otherwise();
    begun = true;
    if (/^\S/.test(line)) ours = keys.includes(/^(["']?)([\w-]+)\1\s*:/.exec(line)?.[2]);
    if (ours) found.add(i);
  });
  return found;
}

const envName = (line) => /^\s*(?:export\s+)?(\w+)\s*=/.exec(line)?.[1];
function envLines(lines, keys) {
  return new Set(lines.flatMap((line, i) => (keys.includes(envName(line)) ? [i] : [])));
}

const IN_THE_WAY = { toml: tomlLines, yaml: yamlLines, env: envLines, shell: () => new Set() };

/* ── Lines and marks ─────────────────────────────────────────────────────── */

const BOM = '\uFEFF';
/** A file's lines. On Windows each keeps the \r it ends in. */
function linesOf(text) {
  const lines = text.replace(BOM, '').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}
const textOf = (lines, like) =>
  lines.length ? (like.startsWith(BOM) ? BOM : '') + lines.map((line) => `${line}\n`).join('') : '';
const lineEnd = (text) => (text.includes('\r\n') ? '\r' : '');
const words = (line) => line.replace(/\r$/, '');

/** The indices of the lines of our block, marks included. */
function marked(lines) {
  const found = new Set();
  let from = -1;
  lines.forEach((line, i) => {
    if (/^\s*# >>> AIGROW setup/.test(line)) from = i;
    if (from < 0 || !line.includes(CLOSE)) return;
    for (let j = from; j <= i; j++) found.add(j);
    from = -1;
  });
  if (from >= 0)
    throw new Refusal(
      `the line "${CLOSE}" is missing from it. Take the AIGROW lines out by hand, then try again`
    );
  return found;
}

/** The lines without our block, with the owner's own back in use. */
function withoutBlock(lines) {
  const ours = marked(lines);
  return lines
    .filter((_, i) => !ours.has(i))
    .map((line) => (line.startsWith(ASIDE) ? line.slice(ASIDE.length) : line));
}

/** At the top the closing mark ends our last line: on a line of its own Codex
 *  would write its new tables above it, inside our block. */
const blockOf = ({ place, lines }) =>
  place === 'top'
    ? [OPEN, ...lines.slice(0, -1), `${lines.at(-1)} ${CLOSE}`]
    : [OPEN, ...lines, CLOSE];

/** Where the line `models:` is and how far its first item is set in. */
function modelList(lines) {
  const at = lines.findIndex((line) => /^models:/.test(line));
  if (at < 0) return { at };
  if (!/^models:\s*(#.*)?\s*$/.test(lines[at])) throw otherwise();
  const next = lines.slice(at + 1).find((line) => !isBlank(line));
  return { at, pad: /^( *)- /.exec(next ?? '')?.[1] };
}

/* ── The block in, and out ───────────────────────────────────────────────── */

/** The text with our block in it, in place of an earlier one. */
export function addBlock(text, block) {
  const end = lineEnd(text);
  const lines = withoutBlock(linesOf(text));
  const inTheWay = IN_THE_WAY[block.format](lines, block.keys);
  let own = lines.map((line, i) => (inTheWay.has(i) ? ASIDE + line : line));
  if (own.every((line) => line.trim() === '')) own = (block.first ?? []).map((line) => line + end);
  const added = (pad = '') => blockOf(block).map((line) => pad + line + end);

  if (block.place === 'top') return textOf([...added(), ...own], text);
  if (block.place === 'end') return textOf([...own, ...added()], text);
  const { at, pad = '  ' } = modelList(own);
  if (at < 0) return textOf([...own, `models:${end}`, ...added(pad)], text);
  return textOf([...own.slice(0, at + 1), ...added(pad), ...own.slice(at + 1)], text);
}

/** The settings, commands or list items in these lines, each with its name, its
 *  words and the places of its lines. Comments and whole tables are none. */
function partsOf(lines, { format, place }) {
  const parts = [];
  let toml = { string: null, depth: 0 };
  let pad = 0;
  for (const [i, whole] of lines.entries()) {
    const line = words(whole);
    const last = parts.at(-1);
    let name;
    let goesOn;
    if (place === 'models') {
      const item = /^( *)- (.*)/.exec(line);
      const indent = /^ */.exec(line)[0].length;
      goesOn = last?.open && (!line.trim() || indent > pad);
      if (item && !goesOn) [pad, name] = [item[1].length, item[2].replace(/["']/g, '')];
    } else if (format === 'toml') {
      goesOn = toml.string || toml.depth > 0;
      if (!goesOn && TOML_TABLE.test(line)) break;
      const setting = !goesOn && TOML_SETTING.exec(line);
      if (setting) name = bareName(setting[1]);
      toml = tomlOpen(line, toml);
    } else if (format === 'yaml') {
      goesOn = last?.open && /^[\s-]/.test(line) && !isBlank(line);
      name = /^(["']?)([\w-]+)\1\s*:/.exec(line)?.[2];
    } else if (format === 'shell') {
      goesOn = last?.open && last.text.endsWith('\\');
      if (!isBlank(line)) name = line.trim().split(/\s+/).slice(0, 3).join(' ');
    } else name = envName(line);

    const text = line.slice(pad);
    if (goesOn && last?.open) {
      last.text += `\n${text}`;
      last.at.push(i);
    } else {
      if (last) last.open = false;
      if (name) parts.push({ name, text, at: [i], open: true });
    }
  }
  return parts;
}

/** The places of the lines that are still ours. */
function stillOurs(lines, block, isOurs) {
  const set = new Map(partsOf(block.lines, block).map(({ name, text }) => [name, text]));
  const parts = partsOf(lines, block).filter(
    ({ name, text }) => set.has(name) && isOurs(text, set.get(name))
  );
  return new Set(parts.flatMap(({ at }) => at));
}

/** The settings of a block that these lines have already. Lines that cannot be
 *  read have none we know of. */
function settingsIn(lines, { format, keys }) {
  try {
    return keys.filter((key) => IN_THE_WAY[format](lines, [key]).size > 0);
  } catch {
    return [];
  }
}

/** The text without what is still ours of our block: a line of it that others
 *  have changed since stays. `original` is the file as it was before us: when
 *  the tool wrote its settings anew without the comments, our lines are known
 *  by their words and the owner's come back from there. */
export function dropBlock(text, block, original = '', isOurs = (now, set) => now === set) {
  const lines = linesOf(text);
  const bare = lines.map((line) => line.replace(` ${CLOSE}`, ''));
  const within = marked(lines);
  const places = within.size ? [...within].filter((i) => !isMark(lines[i])) : [...lines.keys()];
  const looked = places.map((i) => bare[i]);
  const ours = stillOurs(looked, block, isOurs);
  if (!within.size && !ours.size) return text;

  const aside = [...lines.keys()].filter((i) => within.size && lines[i].startsWith(ASIDE));
  const gone = new Set([...aside, ...[...within].filter((i) => isMark(lines[i]))]);
  places.forEach((i, at) => ours.has(at) && gone.add(i));
  const rest = bare.filter((_, i) => !gone.has(i));

  // The owner's lines come back, but for what is set anew by now: the same
  // setting twice is an error, and the newer one is what they want.
  const old = within.size
    ? aside.map((i) => lines[i].slice(ASIDE.length))
    : replacedIn(linesOf(original), block);
  const anew = settingsIn(rest, block);
  const passed = anew.length ? IN_THE_WAY[block.format](old, anew) : new Set();
  const back = new Map(
    old.flatMap((line, at) => (passed.has(at) ? [] : [[aside[at] ?? at, line]]))
  );
  const left = within.size
    ? bare.flatMap((line, i) => (back.has(i) ? [back.get(i)] : gone.has(i) ? [] : [line]))
    : withOriginal(rest, [...back.values()], block);

  if (block.place === 'models') {
    const { at, pad } = modelList(left);
    // Continue does not start on a list with nothing in it.
    if (at >= 0 && pad === undefined) left.splice(at, 1);
  }
  return textOf(left, text);
}

/** A line that is one of our marks and nothing else. */
const isMark = (line) => words(line).trim() === CLOSE || /^\s*# >>> AIGROW setup/.test(line);

/** The lines of the original that ours had replaced. */
function replacedIn(lines, block) {
  const inTheWay = IN_THE_WAY[block.format](lines, block.keys);
  return lines.filter((_, i) => inTheWay.has(i));
}

function withOriginal(left, back, block) {
  if (block.place === 'end') return [...left, ...back];
  // What stood in a table of its own cannot go back above the first one.
  const table = back.findIndex((line) => TOML_TABLE.test(line));
  return [...(table < 0 ? back : back.slice(0, table)), ...left];
}

/** The lines of a TOML file above its first table, or those of one table. */
export function tomlPart(text, name = '') {
  let open = { string: null, depth: 0 };
  let at = '';
  const kept = linesOf(text).filter((line) => {
    const table = !open.string && open.depth === 0 && TOML_TABLE.exec(line);
    open = tomlOpen(line, open);
    if (table) at = bareName(table[1]);
    return !table && at === name;
  });
  return kept.join('\n');
}

/** Whether nothing is left in a file but what we started it with. */
export const isOnlyOurs = (text, block) =>
  linesOf(text).every((line) => !line.trim() || (block.first ?? []).includes(words(line)));
