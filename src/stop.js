/* Stopping: at a question, or in the middle of a write, which is finished
   first. */
import { setImmediate } from 'node:timers/promises';

/** The exit code of a program each of these ends, as shells give it. */
const CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };

/** Ctrl+C, a stop by the system, or the end of the input at a question. */
export class Stopped extends Error {
  /** `done` says what was written before it took effect, if anything was. */
  constructor(signal = 'SIGINT', done = '') {
    super(signal);
    this.code = CODES[signal];
    this.done = done;
  }
}

/** Does `work`, which waits for nothing, to its end. A stop meanwhile takes
 *  effect after it. */
export async function uninterrupted(work, done) {
  let signal;
  const hold = (name) => (signal ??= name);
  for (const name of Object.keys(CODES)) process.on(name, hold);
  try {
    const result = work();
    // Node hears of a signal between two turns of its loop.
    for (let turn = 0; turn < 2; turn++) await setImmediate();
    if (signal) throw new Stopped(signal, done);
    return result;
  } finally {
    for (const name of Object.keys(CODES)) process.off(name, hold);
  }
}
