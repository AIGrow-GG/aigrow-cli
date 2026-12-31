/* The user variable AIGROW_API_KEY on Windows, which some tools read the key
   from there. PowerShell sets it, as Windows itself does under Settings. The
   key goes to it in the environment and never in the command line, where other
   programs on the computer could read it. */
import { spawnSync } from 'node:child_process';
import { Refusal } from './refusal.js';
import { KEY_VARIABLE } from './tools.js';

const GET = `[Console]::Out.Write([Environment]::GetEnvironmentVariable('${KEY_VARIABLE}', 'User'))`;
const SET = `$new = $env:AIGROW_NEW_VALUE; if (-not $new) { $new = [NullString]::Value }; [Environment]::SetEnvironmentVariable('${KEY_VARIABLE}', $new, 'User')`;

export function userVariable(computer, run = spawnSync) {
  const root = computer.env.SystemRoot || 'C:\\Windows';
  const shell = computer.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const ask = (script, env = {}) => {
    const { status, stdout } = run(shell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8',
      env: { ...computer.env, ...env },
      windowsHide: true,
    });
    if (status !== 0) throw new Refusal(`Windows did not let the variable ${KEY_VARIABLE} be set`);
    return stdout.trim();
  };
  return {
    get: () => ask(GET),
    /** An empty value takes the variable away. */
    set: (value) => void ask(SET, { AIGROW_NEW_VALUE: value }),
  };
}
