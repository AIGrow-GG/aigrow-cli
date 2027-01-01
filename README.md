# aigrow

Connects your coding tools to the [AIGROW](https://aigrow.gg/ai-api?utm_source=npm&utm_medium=cli) API with one command. It writes the settings of Claude Code, Codex CLI and nine others for you, and puts them back when you ask.

```bash
cd ~
npx --allow-remote=root https://aigrow.gg/aigrow-1.0.2.tgz
```

Run it from your home folder, because npx reads settings from the folder it is started in: a project somebody else wrote could run its own code that way. In the Windows Command Prompt the first line is `cd %USERPROFILE%`. No tool needs a project folder for this.

It lists the tools it finds on your computer and asks which to connect. Then it asks for your key, without showing it, and checks it with AIGROW before it changes anything. At the end it sends one short request, well under a cent of credit, and tells you what it cost.

AIGROW sells prepaid credit for Claude, GPT, Gemini and other models, all on one key. You need a key with credit on it: [buy credit](https://aigrow.gg/ai-api?utm_source=npm&utm_medium=cli) or [open your keys](https://aigrow.gg/dashboard/api/keys).

## Commands

The command as it is connects the tools. Two words after it do something else:

| Word    | What it does                                                                                                                  |
| :------ | :---------------------------------------------------------------------------------------------------------------------------- |
| `check` | says for each tool whether it is connected, whether its key works, how much credit is left, and what is wrong if something is |
| `undo`  | puts every file back as it was                                                                                                |

```bash
cd ~
npx --allow-remote=root https://aigrow.gg/aigrow-1.0.2.tgz undo
```

`undo` and `check` take `--tools claude-code,aider` to look at some tools only, and no other option. Without them, the options are:

| Option         |                                                                                                 |
| :------------- | :---------------------------------------------------------------------------------------------- |
| `--tools LIST` | only these tools, by the names in the table below                                               |
| `--all`        | every tool found, without asking which                                                          |
| `--key-stdin`  | reads the key from the input, for example from a password manager                               |
| `--no-test`    | does not send the test request                                                                  |
| `--dry-run`    | shows every line it would write, and none of what your files hold now; writes and sends nothing |
| `--in-repo`    | writes the key even in a file that git tracks                                                   |

The key can also come from the variable `AIGROW_API_KEY`. It is never taken as an argument, because your shell would keep it in its history.

## Where it comes from

The command takes the package from aigrow.gg, our own site. We do not publish it on npm: if you see a package named `aigrow` there, it is not ours. Do not give it your key.

- `--allow-remote=root` is npm's own option to take a package from a web address you name. npm 12 refuses one without it. It has nothing to do with the root user of your computer. Some versions of npm 11 say they do not know the option, and work all the same.
- Each version has an address of its own, and what is there never changes. The newest one is in the [guide](https://aigrow.gg/ai-api/guide#command).
- [aigrow-1.0.2.json](https://aigrow.gg/aigrow-1.0.2.json) has the commit the package was built from, its files and its SHA-256.

## What it writes, and where

| Tool        | Name          | File                                                                       |
| :---------- | :------------ | :------------------------------------------------------------------------- |
| Claude Code | `claude-code` | `~/.claude/settings.json`                                                  |
| Codex CLI   | `codex-cli`   | `~/.codex/config.toml`                                                     |
| OpenCode    | `opencode`    | `~/.config/opencode/opencode.json` or `.jsonc`                             |
| Cline CLI   | `cline`       | `~/.cline/data/settings/providers.json`                                    |
| Aider       | `aider`       | `~/.aider.conf.yml`                                                        |
| Goose       | `goose`       | `~/.config/goose/config.yaml` and `custom_providers/aigrow.json` beside it |
| Crush       | `crush`       | `~/.config/crush/crushrc`                                                  |
| Gemini CLI  | `gemini-cli`  | `~/.gemini/settings.json` and `~/.gemini/.env`                             |
| Qwen Code   | `qwen-code`   | `~/.qwen/settings.json`                                                    |
| Zed         | `zed`         | `~/.config/zed/settings.json`                                              |
| Continue    | `continue`    | `~/.continue/config.yaml` and `~/.continue/.env`                           |

On Windows, Goose and Zed keep these files under `%APPDATA%`.

It writes AIGROW's address, your key or where to read it, and the models to use. These are the settings of the [guides on aigrow.gg](https://aigrow.gg/ai-api/guide?utm_source=npm&utm_medium=cli), where you can read each line. In Codex it also turns web search off, since that does not run through AIGROW.

Your key, the list of what was changed and the copies of your old settings are kept in `~/.config/aigrow-cli`, or in `%LOCALAPPDATA%\aigrow-cli` on Windows. Git ignores that folder. On Windows, tools that cannot read a key from a file get it from a user variable, `AIGROW_API_KEY`, which `undo` puts back too.

Cursor, and the editor extensions of Cline, Kilo Code and Roo Code, keep their settings on a screen of their own. For those it prints the values to type in.

## How it treats your settings

- Before a file changes, a dated copy of it is made in `~/.config/aigrow-cli/copies`, such as `claude-code.settings.json.2026-12-31-093005.bak`.
- Only the lines AIGROW needs change. Everything else stays, comments included.
- A file it cannot edit safely is left alone. It tells you why and prints the lines to add by hand.
- Files that hold the key can be read by your user only, on Linux and macOS.
- If your settings folder is in a git repository, it does not write the key there unless you add `--in-repo`. It cannot see a bare repository of dotfiles, the kind used with `git --git-dir`: if you have one, look at what it tracks before you commit.

## Undo

`undo` gives back the same file, byte for byte. If you or the tool changed the file in the meantime, only the AIGROW lines go. A line you have since pointed at something else is yours, so it stays. Undo then keeps the dated copies and tells you what stays, where and why. Git goes on ignoring `~/.config/aigrow-cli` until nothing is left in it.

If you also ran the setup script of aigrow.gg after this tool, undo asks you to put that back first.

Undo does not delete the key itself. You can do that at [aigrow.gg/dashboard/api/keys](https://aigrow.gg/dashboard/api/keys).

## Privacy

- It connects to `aigrow.gg` only. It sends your key there to read the balance, reads the list of models, and sends one test request that says "Reply with one word: ready".
- No telemetry. It does not send which tools you have, your paths or your settings.
- It has no dependencies and no install script.
- Your key is never printed whole.

Once a tool is connected, what you ask it goes to AIGROW: see the [privacy policy](https://aigrow.gg/privacy).

## Good to know

- It needs Node.js 20 or later.
- On Windows, tests write, check and put back the settings of every tool, but none of the tools has been started there with them yet. If one goes wrong on your computer, write to us.
- Use a recent Gemini CLI. Version 0.49 swaps the model in its settings for one of its own, and AIGROW then answers "Unknown model". Version 0.74.1 works.
- Behind a proxy, Node.js uses your proxy variables when `NODE_USE_ENV_PROXY=1` is set (Node.js 22.21, or 24 and later).
- Without Node.js there is a shell script that writes the same settings: `curl -fsSL https://aigrow.gg/setup.sh | sh`

Questions and bugs: hello@aigrow.gg

AIGROW is independent. It is not affiliated with or endorsed by the makers of these tools or of the models.

MIT license.
