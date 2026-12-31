/* What the commands print more than once: addresses, sums, keys cut short and
   the lines to add by hand. */
import { readFileSync } from 'node:fs';

const SITE = 'https://aigrow.gg';
export const { version: VERSION } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8')
);
/* How a person runs this tool. It comes from our own site: the name on npm is
   not ours. npx keeps what it once took from an address, so each version has
   one of its own. npm 12 takes a package from an address only when told to. */
const COMMAND = `npx --allow-remote=root ${SITE}/aigrow-${VERSION}.tgz`;
/** The lines to copy, which no other module writes. npx obeys the .npmrc and
 *  takes the packages of the folder it is started in, so in a stranger's project
 *  it can run other code under our address. From the home folder it reads what
 *  is the owner's own. */
export const toRun = (words = '') => `  cd ~\n  ${`${COMMAND} ${words}`.trim()}`;
export const LINKS = {
  buy: `${SITE}/ai-api?utm_source=npm&utm_medium=cli`,
  keys: `${SITE}/dashboard/api/keys`,
  credit: `${SITE}/dashboard/api/credit`,
  usage: `${SITE}/dashboard/api/usage`,
  models: `${SITE}/v1/models`,
  guide: (tool) => `${SITE}/ai-api/guide/${tool}`,
  guides: `${SITE}/ai-api/guide`,
  command: `${SITE}/ai-api/guide#command`,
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

/** What an edit adds, for a person to read or to add. */
export const byHand = (edit) =>
  edit.whole ?? (edit.block ? edit.block.lines.join('\n') : nested(edit.members));

/** Two columns, the first as wide as its longest word. */
export function columns(rows, by = '      ') {
  const width = Math.max(...rows.map(([name]) => name.length));
  return rows.map(([name, value]) => `${by}${name.padEnd(width)}  ${value}`).join('\n');
}

/** "a, b and c" */
export const listed = (names) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
