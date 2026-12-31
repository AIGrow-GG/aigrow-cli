/* Members of a JSON file set and taken out in the text itself, so comments,
   trailing commas and layout stay as the owner wrote them.

   A member is named by its steps from the top: ['env', 'ANTHROPIC_MODEL']. A
   step { holds: text } is the item of a list that has this text in it, spaces
   aside. */
import { Refusal } from './refusal.js';

const GAP = /(?:[\s\uFEFF]|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
const SCALAR = /"(?:[^"\\]|\\[\s\S])*"|[-+.0-9A-Za-z]+/y;

const lengthAt = (pattern, text, at) => {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0].length ?? 0;
};
const notJson = () => new Refusal('it is not valid JSON');

/** Past the spaces and comments at `at`. */
const skip = (text, at) => at + lengthAt(GAP, text, at);

/** Past the value that starts at `at`. */
function past(text, at) {
  const scalar = lengthAt(SCALAR, text, at);
  if (scalar) return at + scalar;
  if (text[at] !== '{' && text[at] !== '[') throw notJson();
  let i = skip(text, at + 1);
  while (i < text.length && text[i] !== '}' && text[i] !== ']') {
    i = skip(text, text[i] === ',' || text[i] === ':' ? i + 1 : past(text, i));
  }
  if (i >= text.length) throw notJson();
  return i + 1;
}

/** The text without comments and trailing commas, which JSON.parse refuses and
 *  most of the tools allow. */
function plain(text) {
  const pieces = [];
  for (let i = skip(text, 0); i < text.length; ) {
    const length = lengthAt(SCALAR, text, i) || 1;
    const piece = text.slice(i, i + length);
    if ((piece === '}' || piece === ']') && pieces.at(-1) === ',') pieces.pop();
    pieces.push(piece);
    i = skip(text, i + length);
  }
  // The space keeps two values with no comma between them apart, and wrong.
  return pieces.join(' ');
}

/** The JSON of a settings file as an object; an empty file is an empty one. */
export function parse(text) {
  const bare = plain(text);
  if (!bare) return {};
  let value;
  try {
    value = JSON.parse(bare);
  } catch {
    throw notJson();
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new Refusal('it is not a JSON object');
  return value;
}

/** One value of such a text, as JSON.stringify writes it. */
export const compact = (text) => JSON.stringify(JSON.parse(plain(text)));

const isList = (step) => step.holds !== undefined;
const packed = (text) => text.replace(/\s/g, '');

/** The member or item a step names in the container at `at`: where it starts,
 *  where its value does, where that ends and the comma before it. A name
 *  written twice counts where a parser takes it, at the last one. */
function find(text, at, step) {
  let hit = null;
  let comma = -1;
  let i = skip(text, at + 1);
  while (text[i] !== '}' && text[i] !== ']') {
    if (text[i] === ',') {
      comma = i;
      i = skip(text, i + 1);
      continue;
    }
    const start = i;
    let value = i;
    let end = past(text, i);
    let same;
    if (isList(step)) {
      same = packed(text.slice(value, end)).includes(packed(step.holds));
    } else {
      same = JSON.parse(text.slice(start, end)) === step;
      value = skip(text, skip(text, end) + 1);
      end = past(text, value);
    }
    if (same) hit = { start, value, end, comma };
    i = skip(text, end);
  }
  return hit;
}

/** The innermost container there is on the way to a member, how many steps
 *  lead to it, and the member itself when it is there. */
function follow(text, steps) {
  let inside = skip(text, 0);
  for (let depth = 0; ; depth++) {
    const opens = isList(steps[depth]) ? '[' : '{';
    if (text[inside] !== opens) {
      const wrong = opens === '{' ? 'not an object' : 'not a list';
      const is = text.startsWith('null', inside) ? 'null' : wrong;
      throw new Refusal(`"${steps[depth - 1]}" in it is ${is}`);
    }
    const hit = find(text, inside, steps[depth]);
    if (!hit || depth === steps.length - 1) return { inside, depth, hit };
    inside = hit.value;
  }
}

/** A member's value as the text has it, or undefined. */
export function valueAt(text, steps) {
  parse(text);
  if (skip(text, 0) >= text.length) return undefined;
  const { hit } = follow(text, steps);
  return hit ? text.slice(hit.value, hit.end) : undefined;
}

/** `text` once it has been read again, so that no edit leaves a broken file. */
function checked(text) {
  parse(text);
  return text;
}

/** The text with a member set to `value`, which is JSON already. It goes in
 *  front of the others: whatever comes after it needs no change. */
export function setMember(text, steps, value) {
  parse(text);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const unit = /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ';
  const pad = (depth) => eol + unit.repeat(depth);
  const laid = (json, depth) => json.replace(/\n( *)/g, (_, s) => pad(depth + s.length / 2));

  if (skip(text, 0) >= text.length) text = `${text}{}${eol}`;
  const { inside, depth, hit } = follow(text, steps);
  if (hit)
    return checked(text.slice(0, hit.value) + laid(value, steps.length) + text.slice(hit.end));

  let added = laid(value, steps.length);
  for (let i = steps.length - 1; i >= depth; i--) {
    if (!isList(steps[i])) added = `${JSON.stringify(steps[i])}: ${added}`;
    if (i === depth) break;
    const [open, close] = isList(steps[i]) ? '[]' : '{}';
    added = open + pad(i + 1) + added + pad(i) + close;
  }
  // A comment beside the opening bracket is about the whole container.
  const beside = /^[^\S\n]*(?:\/\/[^\n\r]*|\/\*[^\n]*?\*\/[^\S\n\r]*)(?=\r?\n)/;
  const at = inside + 1 + (beside.exec(text.slice(inside + 1))?.[0].length ?? 0);
  const [before, after] = [text.slice(0, at), text.slice(at)];
  const gap = /^\s*/.exec(after)[0];
  if (!'}]'.includes(text[skip(text, at)])) return checked(`${before}${gap}${added},${after}`);
  return checked(before + pad(depth + 1) + added + (gap.includes('\n') ? '' : pad(depth)) + after);
}

/** The text without a member, and with one comma less. */
export function dropMember(text, steps) {
  if (valueAt(text, steps) === undefined) return text;
  const { hit } = follow(text, steps);
  let before = text.slice(0, hit.start);
  let end = skip(text, hit.end);
  if (text[end] === ',') end++;
  else {
    end = hit.end;
    if (hit.comma >= 0) before = text.slice(0, hit.comma) + text.slice(hit.comma + 1, hit.start);
  }
  const after = text.slice(end);
  const trimmed = before.trimEnd();
  // What follows on the same line must not land behind a comment.
  const joins = !before.slice(trimmed.length).includes('\n') || /^[^\S\n]*(?:\/\/|\n)/.test(after);
  return checked(joins ? trimmed + after : before + after.trimStart());
}
