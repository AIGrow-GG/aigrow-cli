/* `npx aigrow`: find the tools, ask which and for the key, ask AIGROW whether
   the key is good, write the settings, send one short request. Nothing is
   written before the key is accepted. */
import { readAll } from './ask.js';
import { commit, prepare, sweep } from './changes.js';
import { settingsOf } from './look.js';
import { Refusal } from './refusal.js';
import { uninterrupted } from './stop.js';
import { ANY_TOOL, APPS, KEY_VARIABLE, TOOLS } from './tools.js';
import {
  LINKS,
  SAMPLE_KEY,
  byHand,
  changedLines,
  columns,
  cost,
  credit,
  indented,
  linesOfOurs,
  listed,
  shortKey,
  withoutKeys,
} from './words.js';

const KEY_LENGTH = 46;

/** What is wrong with the look of a key, before it is sent anywhere. */
export function problemWith(key) {
  if (/^AG(-[A-Z0-9]+)+$/i.test(key))
    return `That looks like a redemption code. Add its credit at ${LINKS.credit}, then make a key at ${LINKS.keys}`;
  if (!/^(ag_|sk-)/.test(key)) return 'That is not an AIGROW key: one starts with ag_.';
  if (!/^[\w-]+$/.test(key)) return 'That key holds a character no AIGROW key has.';
  if (key.length !== KEY_LENGTH)
    return `That is ${key.length} characters, and a whole key has ${KEY_LENGTH}.`;
  return null;
}

async function pickTools({ computer, say, ask }, { tools, all }) {
  if (tools) return tools;
  const found = TOOLS.filter((tool) => tool.found(computer));
  if (found.length === 0 || all) return found;
  if (!ask) throw new Refusal('nobody to ask here: add --all, or --tools with a list');
  say('Found on this computer:');
  found.forEach((tool, i) => say(`  ${i + 1}  ${tool.name}`));
  const answer = await ask.question('Connect which? Enter for all, or their numbers: ');
  if (!answer) return found;
  const numbers = answer.split(/[\s,]+/);
  const picked = found.filter((_, i) => numbers.includes(String(i + 1)));
  if (picked.length === 0) throw new Refusal('none of those numbers is in the list');
  return picked;
}

/** A key AIGROW has accepted, and what it can still spend. */
async function acceptedKey({ computer, state, api, say, ask }, { keyStdin }) {
  let key = '';
  let from = '';
  const saved = state.readKey();
  const given = computer.env[KEY_VARIABLE]?.trim();
  if (keyStdin) key = await readAll();
  // On Windows we put it there ourselves, so there it is only the last key.
  else if (given && !(ask && given === saved)) {
    key = given;
    from = ` from ${KEY_VARIABLE}`;
  } else if (ask) {
    if (!saved) say(`\nNo key yet? Buy credit at ${LINKS.buy}`);
    say(`${saved ? '\n' : ''}Your keys are at ${LINKS.keys}`);
    const orSaved = saved ? `, or Enter for ${shortKey(saved)} from last time` : '';
    key = (await ask.secret(`Paste your key (it does not show)${orSaved}: `)) || saved;
  } else {
    key = saved;
    if (!key)
      throw new Refusal(
        `no key to use. Put it in ${KEY_VARIABLE}, or pipe it in with --key-stdin. No key yet? ${LINKS.buy}`
      );
  }

  for (let tries = 1; ; tries++) {
    let problem = key ? problemWith(key) : 'No key was typed.';
    if (!problem) {
      try {
        const remaining = await api.balance(key);
        say(`Key ${shortKey(key)}${from} accepted: ${credit(remaining)} of credit left.`);
        return { key, remaining };
      } catch (error) {
        if (error.why !== 'key') throw error;
        problem = error.message;
      }
    }
    if (!ask || keyStdin || tries === 3) throw new Refusal(problem);
    say(from ? `The key${from} does not work. ${problem}` : problem);
    from = '';
    key = await ask.secret('Paste your key (it does not show): ');
  }
}

/** What each edit of a tool would do, unless something here speaks against. */
function prepared(computer, tool, asked) {
  const reason = tool.refuses?.(computer, asked);
  if (reason) throw new Refusal(reason);
  return tool.edits(computer, asked).map((edit) => prepare(computer, edit, asked));
}

/** The change of every file of a tool, or none of them. */
function connectOne({ computer, state }, tool, asked) {
  const changes = prepared(computer, tool, asked);
  const done = [];
  try {
    for (const change of changes) done.push(commit(computer, state, tool.id, change, asked.key));
  } catch (error) {
    for (const change of done.reverse()) change.revert();
    throw error;
  }
  return done;
}

function sayByHand({ computer, say, address, state }, tool, error) {
  const where = error.file ? `${computer.short(error.file)} was left alone: ` : '';
  say(`  NOT CONNECTED. ${where}${error.message}.`);
  if (!error.file) return; // the reason is about the computer, and no line would help
  say('  To do it by hand:');
  const asked = { api: address, key: SAMPLE_KEY, keyFile: state.keyFile };
  for (const edit of tool.edits(computer, asked)) {
    say(`    in ${computer.short(edit.file)}`);
    say(indented(byHand(edit)));
  }
  say(`  Guide: ${LINKS.guide(tool.id)}`);
}

/** The apps that take their settings on a screen of their own. */
function sayApps({ computer, say, address }) {
  for (const app of APPS.filter(({ found }) => found(computer))) {
    say(`\n${app.name} has no settings file for this. In ${app.where}:`);
    say(columns(app.values(address)));
    if (app.note) say(`  ${app.note}`);
    say(`  Guide: ${LINKS.guide(app.guide)}`);
  }
}

function sayNoneFound({ say, address }) {
  say(`Found none of the tools it can connect: ${listed(TOOLS.map(({ name }) => name))}.`);
  say('Install one and run this again. Any other tool asks for these:');
  say(columns(ANY_TOOL(address)));
  say(`  Guides: ${LINKS.guides}`);
}

function dryRun({ computer, say, address, state }, tools) {
  for (const tool of tools) {
    say(`\n${tool.name}`);
    const asked = { api: address, key: SAMPLE_KEY, keyFile: state.keyFile, inRepo: true };
    try {
      for (const { file, text, after, edit } of prepared(computer, tool, asked)) {
        const isOurs = linesOfOurs(edit);
        say(`  ${computer.short(file)}`);
        for (const line of changedLines(text, after)) {
          const whole = line.startsWith('+') && isOurs(line.slice(2));
          say(`    ${whole ? line : withoutKeys(line)}`);
        }
      }
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      say(`  ${error.file ? `${computer.short(error.file)}: ` : ''}${error.message}.`);
    }
  }
  say('\nNothing was written, and nothing was sent.');
  return 0;
}

/** On Windows some tools read the key from a user variable. What was in it
 *  before is kept, for the undo. */
function setVariable({ computer, state, variable }, tools, key) {
  if (!computer.windows || !tools.some((tool) => tool.readsVariable)) return false;
  const earlier = state.variable;
  try {
    state.variable = earlier ?? { before: variable.get() };
    state.save();
    variable.set(key);
  } catch (error) {
    state.variable = earlier;
    closeIfUnused({ state, variable });
    throw error;
  }
  return true;
}

/** With no file changed, neither the key nor the variable has a use here. */
function closeIfUnused({ state, variable }) {
  if (Object.keys(state.files).length) return;
  if (state.variable) variable.set(state.variable.before);
  state.close();
}

async function sayModels({ api, say }, tools) {
  const sold = await api.models().catch(() => null);
  const gone = [...new Set(tools.flatMap(({ models }) => models))].filter((id) => !sold?.has(id));
  if (sold && gone.length)
    say(
      `\nNot on sale right now: ${listed(gone)}. A newer version may know better: npx aigrow@latest`
    );
}

async function sayTest({ api, say }, key, remaining) {
  if (remaining <= 0) {
    say(`\nThe key has no credit yet, so no request was sent. Add some at ${LINKS.credit}`);
    say('Your tools start to work as soon as it is there, with nothing to change.');
    return true;
  }
  try {
    const { model, seconds, cost: spent } = await api.test(key);
    const paid =
      spent === null ? `Its cost is at ${LINKS.usage}` : `It cost ${cost(spent)} of credit.`;
    say(
      `\nTest request: ${model} answered in ${Math.max(0.1, seconds).toFixed(1)} seconds. ${paid}`
    );
    return true;
  } catch (error) {
    say(`\nThe settings are written, but the test request did not work: ${error.message}`);
    if (error.why === 'credit') say(`Add credit at ${LINKS.credit}`);
    return false;
  }
}

/** Every file of every tool, with nothing to wait for: the tools connected and
 *  whether a terminal opened from now on has a variable this one lacks. */
function writeAll(context, tools, key, inRepo) {
  const { computer, state, say, address } = context;
  sweep(context);
  state.saveKey(key);
  const opened = setVariable(context, tools, key);
  const asked = { api: address, key, keyFile: state.keyFile, inRepo };
  const connected = [];
  for (const tool of tools) {
    say(`\n${tool.name}`);
    try {
      for (const { file, copy, same } of connectOne(context, tool, asked)) {
        say(`  ${same ? 'already set' : 'wrote'}  ${computer.short(file)}`);
        if (copy) say(`  copy of the old one  ${computer.short(copy)}`);
      }
      for (const note of tool.notes?.(computer) ?? []) say(`  ${note}`);
      const { overruled } = settingsOf(context, tool);
      if (overruled) say(`  But ${overruled}.`);
      connected.push(tool);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      sayByHand(context, tool, error);
    }
  }
  if (connected.length === 0) closeIfUnused(context);
  return { connected, opened };
}

export async function connect(context, options) {
  const { say } = context;
  const tools = await pickTools(context, options);
  if (tools.length === 0) {
    sayNoneFound(context);
    sayApps(context);
    return 1;
  }
  if (options.dryRun) return dryRun(context, tools);

  const { key, remaining } = await acceptedKey(context, options);
  const { connected, opened } = await uninterrupted(
    () => writeAll(context, tools, key, options.inRepo),
    'What is listed is written, and npx aigrow undo puts it back.'
  );

  sayApps(context);
  if (connected.length === 0) return 1;
  await sayModels(context, tools);
  const tested = options.noTest || (await sayTest(context, key, remaining));
  say(`\nNow type: ${connected.map(({ start }) => start).join('  or  ')}`);
  if (opened) say('In a new terminal: this one does not have the key yet.');
  say('Look at it any time:   npx aigrow check');
  say('Put everything back:   npx aigrow undo');
  return tested && connected.length === tools.length ? 0 : 1;
}
