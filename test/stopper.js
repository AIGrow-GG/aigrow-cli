/* Loaded before the command by stop.test.js. It sends the command the signal
   STOP_WITH, either as it puts a file with STOP_AT in its path in place, or
   before the change number STOP_STEP it makes on the disk. */
import fs from 'node:fs';

const { STOP_WITH, STOP_AT, STOP_STEP } = process.env;
let step = 0;
for (const name of [
  'openSync',
  'writeFileSync',
  'renameSync',
  'rmSync',
  'mkdirSync',
  'rmdirSync',
]) {
  const real = fs[name];
  fs[name] = (...words) => {
    const isHere = STOP_AT
      ? name === 'renameSync' && words[1].includes(STOP_AT)
      : ++step === Number(STOP_STEP);
    if (isHere) process.kill(process.pid, STOP_WITH);
    return real(...words);
  };
}
