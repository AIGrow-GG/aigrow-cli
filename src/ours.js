/* Whether a setting is still the one we wrote. Undo takes out what is ours and
   leaves what its owner, or the tool, has put in its place since. */

/** Stands for the key in our own list of changes. */
const KEY = '{key}';
/** Any key of AIGROW: a newer one typed over ours changes nothing. */
const ANY_KEY = /\bag_[\w-]{43}(?![\w-])/g;
const ADDRESS = /https?:\/\/[^\s"'`,()[\]{}\\]+/g;

export const masked = (value, key) => JSON.parse(JSON.stringify(value).replaceAll(key, KEY));

const withoutKey = (text, key) => (key ? text.replaceAll(key, KEY) : text).replace(ANY_KEY, KEY);

/** Whether a text has a key of AIGROW in it: this one or any other. */
export const holdsKey = (text, key) =>
  (key !== '' && text.includes(key)) || text.search(ANY_KEY) !== -1;

const sitesIn = (text) =>
  (text.match(ADDRESS) ?? []).filter((at) => URL.canParse(at)).map((at) => new URL(at).origin);

/** Judges texts with this key. `isOurs(now, set)`: it is what we set, or it
 *  still leads to the same site and only the rest of it changed, which makes
 *  `exact` false. */
export function judge(key) {
  const seen = { exact: true };
  seen.isOurs = (now, set) => {
    if (withoutKey(now, key) === withoutKey(set, key)) return true;
    const [site] = sitesIn(set);
    if (!site || !sitesIn(now).includes(site)) return false;
    seen.exact = false;
    return true;
  };
  return seen;
}
