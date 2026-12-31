/* The few requests this tool makes, all to one address. A redirect is refused,
   so the key cannot follow one to another site. */
import net from 'node:net';
import { shortKey } from './words.js';

const SECONDS = 30;
/** Node gives each address of a site 250 ms to connect, too few on a slow
 *  phone line, where it then says the site cannot be reached. */
const CONNECT_MS = 2000;
/** Small, quick models, tried in this order: the cheapest first, and the next
 *  only when one does not answer. */
const TEST_MODELS = ['gpt-6-luna', 'claude-haiku-5.5', 'gpt-6.1-terra'];
const QUESTION = 'Reply with one word: ready';

/** Why a request did not work: `why` for the program, the message for people. */
export class ApiError extends Error {
  constructor(why, message) {
    super(message);
    this.why = why;
  }
}

/** Words of a server on a terminal: one line, no control characters, and the
 *  key it was asked with cut short. */
const clean = (text, key) =>
  String(text)
    .replaceAll(key || /$^/g, () => shortKey(key))
    .replace(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .trim()
    .slice(0, 400);

function unreachable(error, site, env) {
  const code = error.cause?.code ?? '';
  const proxy = env.HTTPS_PROXY || env.https_proxy;
  if (error.name === 'TimeoutError') return `${site} did not answer in ${SECONDS} seconds.`;
  if (/CERT|SIGNATURE/.test(code))
    return `the connection to ${site} is not private (${code}). A company network often replaces the certificate: set NODE_EXTRA_CA_CERTS to its file, then try again.`;
  if (proxy && env.NODE_USE_ENV_PROXY !== '1')
    return `${site} could not be reached. You have a proxy in HTTPS_PROXY, which Node uses only when told: set NODE_USE_ENV_PROXY=1, then try again.`;
  return `${site} could not be reached (${code || clean(error.cause?.message ?? error.message)}). Check your internet connection.`;
}

export function createApi({ api, agent, env = process.env, wait = 700 }) {
  const site = new URL(api).host;
  net.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_MS);

  /** One request. Gives back the status, the JSON and when the server sent
   *  it, by its own clock. */
  async function request(path, { key, body } = {}) {
    try {
      const response = await fetch(api + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'user-agent': agent,
          ...(key && { authorization: `Bearer ${key}` }),
          ...(body && { 'content-type': 'application/json' }),
        },
        ...(body && { body: JSON.stringify(body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(SECONDS * 1000),
      });
      const text = await response.text();
      let json = {};
      try {
        json = JSON.parse(text) ?? {};
      } catch {
        // Not from the API itself: the status says enough.
      }
      return { status: response.status, json, at: Date.parse(response.headers.get('date')) };
    } catch (error) {
      throw new ApiError('network', unreachable(error, site, env));
    }
  }

  /** The error of an answer that is one, in words that say what to do. */
  function refused({ status, json }, key) {
    const said = clean(json.error?.message ?? '', key);
    if (status === 401)
      return new ApiError(
        'key',
        `AIGROW does not accept this key: ${said || 'it was deleted or copied in part.'}`
      );
    if (status === 402)
      return new ApiError(
        'credit',
        'The key is right, but there is no credit left for it to spend.'
      );
    if (status === 403) return new ApiError('refused', said || 'AIGROW refused this account.');
    if (status === 429)
      return new ApiError('busy', 'Too many requests at once. Wait a minute, then try again.');
    return new ApiError('server', `${site} answered with an error (${status}). ${said}`.trim());
  }

  /** What the key can still spend, in dollars of credit. It costs nothing. */
  async function balance(key) {
    const answer = await request('/v1/balance', { key });
    if (answer.status !== 200) throw refused(answer, key);
    if (typeof answer.json.remaining !== 'number')
      throw new ApiError('server', `${site} gave an answer this tool does not know.`);
    return answer.json.remaining;
  }

  /** The names of the models on sale, or null when the list does not say. */
  async function models() {
    const { status, json } = await request('/v1/models');
    if (status !== 200 || !Array.isArray(json.data) || !json.data.length) return null;
    return new Set(json.data.map((model) => model?.id));
  }

  /** What the last request of this model cost, once it is in the key's list. */
  async function costOf(key, model, since) {
    for (let tries = 0; tries < 4; tries++) {
      if (tries) await new Promise((done) => setTimeout(done, wait));
      const { json } = await request('/v1/usage?limit=5', { key });
      const rows = Array.isArray(json.data) ? json.data : [];
      const row = rows.find((each) => each.model === model && Date.parse(each.created_at) >= since);
      if (row) return typeof row.cost === 'number' ? row.cost : null;
    }
    return null;
  }

  /** One short question to a small model: which one answered, in how many
   *  seconds and at what cost, null when the list does not say yet. */
  async function test(key) {
    let last;
    for (const model of TEST_MODELS) {
      const started = performance.now();
      let answer;
      try {
        answer = await request('/v1/chat/completions', {
          key,
          body: { model, max_tokens: 200, messages: [{ role: 'user', content: QUESTION }] },
        });
      } catch (error) {
        last = error;
        continue;
      }
      const seconds = (performance.now() - started) / 1000;
      if ([401, 402, 403, 429].includes(answer.status)) throw refused(answer, key);
      const text = answer.json.choices?.[0]?.message?.content;
      if (answer.status === 200 && typeof text === 'string' && text.trim()) {
        const since = answer.at - (seconds + 5) * 1000;
        const cost = await costOf(key, model, since).catch(() => null);
        return { model, seconds, cost };
      }
      last = new ApiError('models', 'the models tried did not answer. Try again in a minute.');
    }
    throw last;
  }

  return { balance, models, test };
}
