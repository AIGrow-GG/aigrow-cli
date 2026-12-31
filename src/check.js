/* The command `check`: is each tool connected, does its key work, how much
   credit is left, and if not, why. A key is sent only when the settings
   around it already name AIGROW: the others are of somebody else. */
import { problemWith } from './connect.js';
import { settingsOf, siteOf } from './look.js';
import { Refusal } from './refusal.js';
import { TOOLS } from './tools.js';
import { LINKS, credit, listed, shortKey, toRun } from './words.js';

/** Whether AIGROW sells a model. It takes the makers' own spellings too:
 *  claude-opus-5-5 is claude-opus-5.5. A name with no version, like opus, is
 *  one the tool itself turns into another. */
const isSold = (sold, model) =>
  !/\d/.test(model) ||
  sold.has(
    model
      .replace(/\[\w+\]$/, '')
      .replace(/^\w+\//, '')
      .replace(/(\d)-(?=\d)/g, '$1.')
  ) ||
  sold.has(model);

/** What AIGROW says of a key, asked once for all the tools that share it. */
function askOnce(api) {
  const answers = new Map();
  return async (key) => {
    if (!answers.has(key)) {
      const bad = problemWith(key);
      answers.set(
        key,
        bad
          ? { problem: bad }
          : await api.balance(key).then(
              (remaining) => ({ remaining }),
              (error) => ({ problem: error.message, why: error.why })
            )
      );
    }
    return answers.get(key);
  };
}

export async function check(context, { tools }) {
  const { computer, state, api, say } = context;
  const looked = tools ?? TOOLS;
  const ask = askOnce(api);
  const sold = await api.models().catch(() => null);
  const keys = new Map();
  const absent = [];
  const rows = [];
  let broken = false;

  for (const tool of looked) {
    let is;
    try {
      is = settingsOf(context, tool);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      is = { problem: error.message };
    }
    const here = tool.found(computer) || Object.values(state.files).some((f) => f.tool === tool.id);
    if (!here && !is.connected) {
      absent.push(tool.name);
      continue;
    }
    if (is.key) {
      const answer = await ask(is.key);
      keys.set(is.key, answer);
      if (answer.problem) is.problem = 'its key does not work, see below';
      else if (answer.remaining <= 0) is.problem = 'its key has no credit left';
      else if (is.overruled) is.problem = is.overruled;
      else if (sold && is.model && !isSold(sold, is.model))
        is.problem = `AIGROW does not sell the model it asks for, ${is.model}. The names: ${LINKS.models}`;
    }
    if (is.problem) {
      broken = true;
      rows.push([
        tool.name,
        `${is.connected ? 'connected, but ' : 'not connected: '}${is.problem}`,
      ]);
    } else if (is.elsewhere) {
      rows.push([
        tool.name,
        `connected; its key is in ${is.elsewhere}, which this tool does not read`,
      ]);
    } else if (is.connected) rows.push([tool.name, 'connected']);
    else {
      const other = is.other ? `: it is set to ${siteOf(is.other)?.host || 'another address'}` : '';
      rows.push([tool.name, `not connected${other}`]);
    }
  }

  const width = Math.max(0, ...rows.map(([name]) => name.length));
  for (const [name, words] of rows) say(`${name.padEnd(width)}  ${words}`);
  if (absent.length) say(`${rows.length ? '\n' : ''}Not found here: ${listed(absent)}.`);

  if (keys.size) say('');
  for (const [key, { remaining, problem, why }] of keys) {
    if (problem) say(`Key ${shortKey(key)}: ${problem}`);
    else say(`Key ${shortKey(key)}: works, ${credit(remaining)} of credit left.`);
    if (why === 'key') say(`Make a new one at ${LINKS.keys}, then run:\n${toRun()}`);
    if (remaining <= 0) say(`Add credit at ${LINKS.credit}`);
  }
  const connected = rows.some(([, words]) => words.startsWith('connected'));
  if (!connected) say(`\nTo connect your tools:\n${toRun()}`);
  return connected && !broken ? 0 : 1;
}
