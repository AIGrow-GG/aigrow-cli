/* What the settings of a tool say now, whoever wrote them. */
import fs from 'node:fs';
import { fileOf } from './changes.js';
import { parse } from './json.js';
import { Refusal } from './refusal.js';

/** A settings file for looking at: a missing one is empty. */
function reader(computer, file) {
  const text = () => {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return '';
      throw new Refusal(`${computer.short(file)} cannot be read (${error.code})`);
    }
  };
  const json = () => {
    try {
      return parse(text());
    } catch (error) {
      throw new Refusal(`${computer.short(file)}: ${error.message}`);
    }
  };
  return { text, json, beside: (other) => reader(computer, other) };
}

export const siteOf = (address) => (URL.canParse(address) ? new URL(address) : null);

/** The address a tool is set to and the key it sends, or why there is none.
 *  `overruled` is why it goes elsewhere all the same. */
export function settingsOf({ computer, state, address }, tool) {
  const asked = { api: address, key: state.readKey(), keyFile: state.keyFile };
  const files = tool.edits(computer, asked).map((edit) => reader(computer, fileOf(computer, edit)));
  const seen = tool.look(files, computer, asked);
  // The whole origin: https://aigrow.gg.another.site begins the same way.
  if (!seen.address || siteOf(seen.address)?.origin !== siteOf(address).origin)
    return { connected: false, other: seen.address };
  const is = { connected: true, model: seen.model, overruled: seen.overruled };
  if (seen.elsewhere) return { ...is, elsewhere: seen.elsewhere };
  if (seen.keyFile) {
    const file = seen.keyFile.replace(/^~(?=[\\/])/, computer.home);
    const key = files[0].beside(file).text().trim();
    return key
      ? { ...is, key }
      : { ...is, problem: `its key file is missing: ${computer.short(file)}` };
  }
  if (seen.variable) {
    const key = computer.env[seen.variable];
    const problem = `it reads the key from ${seen.variable}, which this terminal does not have`;
    return key ? { ...is, key } : { ...is, problem };
  }
  return seen.key ? { ...is, key: seen.key } : { ...is, problem: 'its settings have no key' };
}
