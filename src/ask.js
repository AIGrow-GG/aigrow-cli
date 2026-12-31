/* Questions on the terminal. The key is typed or pasted unseen. */
import { createInterface } from 'node:readline';
import { Stopped } from './stop.js';

const ENTER = /[\r\n]/;
const CTRL_C = '\u0003';
const CTRL_D = '\u0004';
const ERASE = ['\u007f', '\b'];
/** What a terminal sends for an arrow, or around a paste. */
// eslint-disable-next-line no-control-regex
const SEQUENCE = /\u001b\[[\d;]*[A-Za-z~]/g;

export function terminal(input = process.stdin, output = process.stdout) {
  const question = (text) =>
    new Promise((resolve, reject) => {
      const lines = createInterface({ input, output });
      lines.on('SIGINT', () => lines.close());
      lines.on('close', () => reject(new Stopped()));
      lines.question(text, (answer) => {
        resolve(answer.trim());
        lines.close();
      });
    });

  /** Nothing of the answer shows, not even its length. */
  const secret = (text) =>
    new Promise((resolve, reject) => {
      let typed = '';
      // Before the question, so that a quick paste stays unseen.
      input.setRawMode(true);
      input.setEncoding('utf8');
      output.write(text);
      const end = (settle, value) => {
        input.off('data', read);
        input.setRawMode(false);
        input.pause();
        output.write('\n');
        settle(value);
      };
      const read = (chunk) => {
        for (const char of chunk.replace(SEQUENCE, '')) {
          if (char === CTRL_C || char === CTRL_D) return end(reject, new Stopped());
          if (ENTER.test(char)) return end(resolve, typed.replace(/\s/g, ''));
          typed = ERASE.includes(char) ? typed.slice(0, -1) : typed + char;
        }
      };
      input.on('data', read);
      input.resume();
    });

  return { question, secret };
}

/** All that is piped in. */
export async function readAll(input = process.stdin) {
  let text = '';
  for await (const chunk of input.setEncoding('utf8')) text += chunk;
  return text.trim();
}
