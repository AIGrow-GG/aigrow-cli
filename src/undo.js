/* The command `undo`: every file as it was before the first run. */
import { sweep, undoFile } from './changes.js';
import { uninterrupted } from './stop.js';
import { COMMAND, LINKS, SCRIPT_UNDO, listed } from './words.js';

/** The setup script of the site keeps copies of its own, for its own undo. */
function sayScript({ computer, state, say }) {
  if (computer.list(computer.join(computer.scripts, 'backup')).length === 0) return;
  say('The setup script of aigrow.gg changed settings here too. To put those back:');
  say(`  ${computer.windows ? SCRIPT_UNDO.powershell : SCRIPT_UNDO.shell}`);
  if (Object.keys(state.files).length) say(`Then once more:\n  ${COMMAND} undo`);
}

/** The Windows variable as it was, unless somebody has set it anew since. */
export function putVariableBack({ state, variable }, key) {
  if (!state.variable || (key && variable.get() !== key)) return;
  variable.set(state.variable.before);
}

function putBack(context, files) {
  const { computer, state, say } = context;
  const key = state.readKey();
  const still = [];
  let failed = false;
  sweep(context);
  if (files.length) say('Putting back:');
  for (const file of files) {
    try {
      const { how, lost, copies, stillHasKey } = undoFile(computer, state, file, key);
      if (how === 'back') say(`  ${computer.short(file)}  as it was`);
      else {
        say(
          `  ${computer.short(file)}  AIGROW taken out; it has changed since, and the rest stays`
        );
        if (lost) say('    the copy of the old one is gone, so what AIGROW replaced is not back');
      }
      for (const copy of copies)
        say(`    a copy of an earlier state stays in ${computer.short(copy)}`);
      if (stillHasKey) still.push(computer.short(file));
    } catch (error) {
      failed = true;
      say(`  NOT DONE  ${computer.short(file)}: ${error.message}.`);
      const backup = state.files[file]?.backup;
      if (backup) say(`    the old one is in ${computer.short(backup)}`);
    }
  }

  if (Object.keys(state.files).length === 0) {
    const wasUsed = key !== '' || files.length > 0;
    putVariableBack(context, key);
    state.close();
    if (!wasUsed) say('Nothing to put back: this tool has changed nothing here.');
    else if (still.length) say(`Done. Your key is still in ${listed(still)}.`);
    else say(`Done. The key itself works until you delete it at ${LINKS.keys}`);
  }
  return failed;
}

export async function undo(context, { tools }) {
  const { state, say } = context;
  const wanted = tools?.map(({ id }) => id);
  const files = Object.keys(state.files).filter(
    (file) => !wanted || wanted.includes(state.files[file].tool)
  );
  if (files.length === 0 && Object.keys(state.files).length > 0) {
    say('Nothing to put back for that.');
    return 0;
  }
  const failed = await uninterrupted(() => putBack(context, files), 'What is listed is done.');
  sayScript(context);
  return failed ? 1 : 0;
}
