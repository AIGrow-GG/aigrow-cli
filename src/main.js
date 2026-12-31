/* The command line: which command, with which options, and how it ends. */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ApiError, createApi } from './api.js';
import { terminal } from './ask.js';
import { check } from './check.js';
import { thisComputer } from './computer.js';
import { connect } from './connect.js';
import { Refusal } from './refusal.js';
import { openState } from './state.js';
import { Stopped } from './stop.js';
import { TOOLS } from './tools.js';
import { undo } from './undo.js';
import { userVariable } from './variable.js';
import { LINKS } from './words.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const HELP = `aigrow ${version}: connects your coding tools to the AIGROW API.

  npx aigrow            find the tools, ask for your key, write their settings
  npx aigrow check      is each one connected, does the key work, credit left
  npx aigrow undo       put every file back as it was

check and undo take --tools and nothing else.

Options
  --tools LIST   only these, separated by commas:
                 ${TOOLS.slice(0, 6)
                   .map(({ id }) => id)
                   .join(',')},
                 ${TOOLS.slice(6)
                   .map(({ id }) => id)
                   .join(',')}
  --all          every tool found, without asking which
  --key-stdin    read the key from the input: pass-manager | npx aigrow --key-stdin --all
  --no-test      do not send the short test request
  --dry-run      show every line that would change; write and send nothing
  --in-repo      write the key even in a file that git tracks
  --help, --version

The key is asked for unseen, or read from AIGROW_API_KEY. It is never taken as
an argument: your shell would keep it in its history.

Keys: ${LINKS.keys}
No key yet: ${LINKS.buy}`;

const COMMANDS = { connect, check, undo };
const OPTIONS = {
  tools: { type: 'string' },
  all: { type: 'boolean' },
  'key-stdin': { type: 'boolean' },
  'no-test': { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  'in-repo': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
};

/** The options of a command besides --help and --version. */
const TAKEN = { connect: Object.keys(OPTIONS), check: ['tools'], undo: ['tools'] };

/** Wrong use of the command: the help is one word away. */
class Misuse extends Error {}

function toolsNamed(list) {
  if (list === undefined) return undefined;
  const ids = list.split(/[\s,]+/).filter(Boolean);
  const unknown = ids.find((id) => !TOOLS.some((tool) => tool.id === id));
  if (unknown || !ids.length)
    throw new Misuse(`--tools takes one or more of: ${TOOLS.map(({ id }) => id).join(', ')}`);
  return TOOLS.filter(({ id }) => ids.includes(id));
}

function read(words) {
  if (words.some((word) => /(?:ag_|sk-)[\w-]{20,}/.test(word)))
    throw new Misuse(
      `do not write the key in the command: your shell has now kept it in its history. Delete that key at ${LINKS.keys}, make a new one, and run npx aigrow: it asks for it`
    );
  let parsed;
  try {
    parsed = parseArgs({ args: words, options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new Misuse(error.message);
  }
  const { values, positionals } = parsed;
  const [command = 'connect', ...rest] = positionals;
  if (!Object.hasOwn(COMMANDS, command) || rest.length)
    throw new Misuse(`there is no command "${positionals.join(' ')}"`);
  const taken = [...TAKEN[command], 'help', 'version'];
  const other = Object.keys(values).find((name) => !taken.includes(name));
  if (other) throw new Misuse(`${command} does not take --${other}`);
  return {
    command,
    help: values.help,
    version: values.version,
    options: {
      tools: toolsNamed(values.tools),
      all: values.all,
      keyStdin: values['key-stdin'],
      noTest: values['no-test'],
      dryRun: values['dry-run'],
      inRepo: values['in-repo'],
    },
  };
}

/** Runs one command and gives back its exit code. `address` is another one in
 *  the tests alone: no option and no variable changes it. */
export async function main(words, { address = 'https://aigrow.gg' } = {}) {
  const say = (line) => console.log(line);
  let command;
  try {
    const asked = read(words);
    ({ command } = asked);
    if (asked.help || asked.version) {
      say(asked.help ? HELP : version);
      return 0;
    }
    if (process.env.SUDO_USER && process.getuid?.() === 0)
      throw new Refusal('run it as yourself, without sudo: the settings are your own');

    const computer = thisComputer();
    const isTerminal = process.stdin.isTTY && process.stdout.isTTY;
    const context = {
      address,
      computer,
      state: openState(computer),
      variable: userVariable(computer),
      api: createApi({ api: address, agent: `aigrow-cli/${version}` }),
      say,
      ask: isTerminal && !asked.options.keyStdin ? terminal() : null,
    };
    return await COMMANDS[command](context, asked.options);
  } catch (error) {
    if (error instanceof Misuse) {
      console.error(`aigrow: ${error.message}\nSee: npx aigrow --help`);
      return 2;
    }
    // The questions and the key come before the first change.
    const unchanged = command === 'connect' ? 'Nothing was changed.' : '';
    if (error instanceof Stopped) {
      console.error(`\nStopped. ${error.done || unchanged}`);
      return error.code;
    }
    if (!(error instanceof Refusal || error instanceof ApiError)) throw error;
    console.error(`aigrow: ${error.message}\n${unchanged}`);
    return 1;
  }
}
