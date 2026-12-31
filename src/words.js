/* What the commands print more than once: addresses, sums, keys cut short and
   the lines to add by hand. */

const SITE = 'https://aigrow.gg';
export const LINKS = {
  buy: `${SITE}/ai-api?utm_source=npm&utm_medium=cli`,
  keys: `${SITE}/dashboard/api/keys`,
  credit: `${SITE}/dashboard/api/credit`,
  usage: `${SITE}/dashboard/api/usage`,
  models: `${SITE}/v1/models`,
  guide: (tool) => `${SITE}/ai-api/guide/${tool}`,
  guides: `${SITE}/ai-api/guide`,
};
export const SCRIPT_UNDO = {
  shell: `curl -fsSL ${SITE}/setup.sh | sh -s -- --undo`,
  powershell: `& ([scriptblock]::Create((irm ${SITE}/setup.ps1))) -Undo`,
};
/** What stands for the key in lines a person copies. */
export const SAMPLE_KEY = 'ag_your_key_here';

/** ag_ab12...yz89, as the console shows a key. */
export const shortKey = (key) => `${key.slice(0, 7)}...${key.slice(-4)}`;

export const credit = (dollars) => `$${dollars.toFixed(2)}`;
/** A cost of one short request, most often under a cent. */
export const cost = (dollars) =>
  dollars > 0 && dollars < 0.01 ? `$${dollars.toFixed(6)}` : credit(dollars);

/** A name that says its value is a secret, up to that value: KEY=, "apiKey": or
 *  --api-key. */
const SECRET_NAME = String.raw`[\w.-]*(?:key|token|secret|passw|authorization|credential)[\w.-]*`;
const SECRET = new RegExp(
  String.raw`(${SECRET_NAME}["']?\s*(?:[:=]\s*|(?<=--[\w-]+)\s+))("(?:[^"\\]|\\.)*"?|'[^']*'?|\S.*)`,
  'gi'
);
/** A line of somebody's settings with no secret in it: the value of every such
 *  name goes, whatever it is, and so does any other long run of key characters. */
export const withoutKeys = (line) =>
  line.replace(SECRET, '$1...').replace(/[A-Za-z0-9_-]{32,}/g, '...');

export const indented = (text, by = '      ') =>
  text
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => by + line)
    .join('\n');

/** The members of an edit as the JSON they make together. */
function nested(members) {
  const whole = {};
  for (const [steps, value] of members) {
    let at = whole;
    steps.forEach((step, i) => {
      if (step.holds !== undefined) at.push(value);
      else if (i === steps.length - 1) at[step] = value;
      else at = at[step] ??= steps[i + 1].holds === undefined ? {} : [];
    });
  }
  return JSON.stringify(whole, null, 2);
}

/** What an edit adds, for a person to add. */
export const byHand = (edit) =>
  edit.whole ?? (edit.block ? edit.block.lines.join('\n') : nested(edit.members));

/** Whether a line that would be added is one of ours, to be shown whole. */
export function linesOfOurs(edit) {
  const bare = (line) =>
    line
      .replace(/ # <<< AIGROW setup$/, '')
      .trim()
      .replace(/,$/, '');
  const ours = new Set(byHand(edit).split('\n').map(bare));
  return (line) => ours.has(bare(line));
}

/** Two columns, the first as wide as its longest word. */
export function columns(rows, by = '      ') {
  const width = Math.max(...rows.map(([name]) => name.length));
  return rows.map(([name, value]) => `${by}${name.padEnd(width)}  ${value}`).join('\n');
}

/** "a, b and c" */
export const listed = (names) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The lines that differ, for --dry-run: "- old" and "+ new". */
export function changedLines(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  // The longest run of lines both have, counted from the end.
  const same = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      same[i][j] =
        a[i] === b[j] ? same[i + 1][j + 1] + 1 : Math.max(same[i + 1][j], same[i][j + 1]);
  const out = [];
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) [i, j] = [i + 1, j + 1];
    else if (j >= b.length || (i < a.length && same[i + 1][j] >= same[i][j + 1]))
      out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  return out.filter((line) => line.length > 2);
}
