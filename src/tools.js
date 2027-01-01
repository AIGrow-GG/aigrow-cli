/* The coding tools, and what each one needs in its settings to run on AIGROW.
   The settings are those of the guides on https://aigrow.gg/ai-api/guide.

   An edit is one file and one of these:
     members  settings of a JSON file: [steps, value] each (json.js)
     block    lines of our own in a text file (block.js)
     whole    a file that is ours alone

   `refuses` gives a reason not to connect the tool on this computer, if there
   is one, and `look` reads what its settings say now.

   Claude goes in the Anthropic format wherever the tool has it: in the OpenAI
   one most of them never ask for the prompt cache, and every request would pay
   for the whole conversation again. */
import { tomlPart } from './block.js';

const OPUS = 'claude-opus-5.6';
const SONNET = 'claude-sonnet-5.6';
const HAIKU = 'claude-haiku-5.5';
const GPT = 'gpt-6.2-sol';
const GEMINI = 'gemini-3.8-flash';
const CONTEXT = 1000000;

/** The variable the tools read the key from on Windows, where they have no
 *  `cat` to read a file with. */
export const KEY_VARIABLE = 'AIGROW_API_KEY';

const quoted = (text) => JSON.stringify(text);
const shellQuoted = (text) => `'${text.replaceAll("'", `'\\''`)}'`;
const yamlQuoted = (text) => `'${text.replaceAll("'", "''")}'`;

/* How a tool's own settings name the key: as it is, a file or a variable. */
const FROM_FILE = /^\{file:(.+)\}$/;
const FROM_VARIABLE = /^\{env:(\w+)\}$/;

/** What turns Claude Code to a cloud of its own, past any address it is given. */
const CLOUDS = ['BEDROCK', 'VERTEX', 'FOUNDRY'].map((cloud) => `CLAUDE_CODE_USE_${cloud}`);
const isOn = (value) => /^(1|true|yes|on)$/i.test(value ?? '');

const tomlText = (part, name) =>
  new RegExp(`^\\s*${name}\\s*=\\s*["']([^"']+)["']`, 'm').exec(part)?.[1];

export const TOOLS = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    start: 'claude',
    models: [OPUS, SONNET, HAIKU],
    found: (c) => c.has('claude') || c.runs(c.inHome('.local', 'bin', 'claude')),
    edits: (c, { api, key }) => [
      {
        file: c.join(c.env.CLAUDE_CONFIG_DIR || c.inHome('.claude'), 'settings.json'),
        members: [
          [['env', 'ANTHROPIC_BASE_URL'], api],
          [['env', 'ANTHROPIC_AUTH_TOKEN'], key],
          // Empty, so that one from your shell stays out of the requests.
          [['env', 'ANTHROPIC_API_KEY'], ''],
          [['env', 'ANTHROPIC_MODEL'], OPUS],
          [['env', 'ANTHROPIC_DEFAULT_OPUS_MODEL'], OPUS],
          [['env', 'ANTHROPIC_DEFAULT_SONNET_MODEL'], SONNET],
          [['env', 'ANTHROPIC_DEFAULT_HAIKU_MODEL'], HAIKU],
        ],
      },
    ],
    notes: () => ['A claude.ai sign-in is not used while this is in place.'],
    look: ([settings], c) => {
      const env = settings.json().env ?? {};
      const cloud = CLOUDS.find((name) => isOn(env[name] ?? c.env[name]));
      return {
        address: env.ANTHROPIC_BASE_URL,
        key: env.ANTHROPIC_AUTH_TOKEN,
        model: env.ANTHROPIC_MODEL,
        overruled: cloud && `${cloud} is set, which sends it there and not to AIGROW`,
      };
    },
  },
  {
    id: 'codex-cli',
    name: 'Codex CLI',
    start: 'codex',
    models: [GPT],
    readsVariable: true,
    found: (c) => c.has('codex') || c.isDirectory(c.inHome('.codex')),
    edits: (c, { api, keyFile }) => {
      const key = c.windows
        ? `env_key = "${KEY_VARIABLE}"`
        : `auth = { command = "cat", args = [${quoted(keyFile)}] }`;
      return [
        {
          file: c.join(c.env.CODEX_HOME || c.inHome('.codex'), 'config.toml'),
          block: {
            format: 'toml',
            place: 'top',
            keys: ['model', 'model_provider', 'web_search', 'model_providers.aigrow'],
            lines: [
              `model = "${GPT}"`,
              'model_provider = "aigrow"',
              'web_search = "disabled"',
              // On one line: a table here would take in the settings below it.
              `model_providers.aigrow = { name = "AIGROW", base_url = "${api}/v1", wire_api = "responses", supports_websockets = false, stream_idle_timeout_ms = 900000, ${key} }`,
            ],
          },
        },
      ];
    },
    look: ([config]) => {
      const text = config.text();
      const top = tomlPart(text);
      const profile = tomlText(top, 'profile');
      const chosen = profile ? tomlPart(text, `profiles.${profile}`) : '';
      const setting = (name) => tomlText(chosen, name) ?? tomlText(top, name);
      const used = setting('model_provider');
      if (used !== 'aigrow' && tomlText(top, 'model_provider') !== 'aigrow') return {};
      const provider =
        /^\s*model_providers\.aigrow\b.*(?:\n\s*model_providers\.aigrow\b.*)*/m.exec(text)?.[0] ??
        /^\s*\[model_providers\.aigrow\](?:\n(?!\s*\[).*)*/m.exec(text)?.[0] ??
        '';
      const file = /args\s*=\s*\[\s*("(?:[^"\\]|\\.)*")/.exec(provider)?.[1];
      const variable = /env_key\s*=\s*"(\w+)"/.exec(provider)?.[1];
      return {
        address: /base_url\s*=\s*"([^"]+)"/.exec(provider)?.[1],
        model: setting('model'),
        overruled: used !== 'aigrow' && `its profile "${profile}" uses ${used}`,
        ...(file ? { keyFile: JSON.parse(file) } : { variable: variable ?? KEY_VARIABLE }),
      };
    },
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    start: 'opencode',
    models: [OPUS, SONNET, HAIKU, GPT],
    readsVariable: true,
    found: (c) => c.has('opencode') || c.runs(c.inHome('.opencode', 'bin', 'opencode')),
    // The format of OpenCode 1, which OpenCode 2 reads as well.
    edits: (c, { api, keyFile }) => [
      {
        file: c.join(c.config, 'opencode', 'opencode.json'),
        orElse: c.join(c.config, 'opencode', 'opencode.jsonc'),
        members: [
          [
            ['provider', 'aigrow'],
            {
              npm: '@ai-sdk/anthropic',
              name: 'AIGROW',
              options: {
                baseURL: `${api}/v1`,
                apiKey: c.windows ? `{env:${KEY_VARIABLE}}` : `{file:${keyFile}}`,
              },
              models: {
                [OPUS]: {},
                [SONNET]: {},
                [HAIKU]: {},
                [GPT]: { provider: { npm: '@ai-sdk/openai-compatible' } },
              },
            },
          ],
          [['model'], `aigrow/${OPUS}`],
          [['small_model'], `aigrow/${HAIKU}`],
        ],
      },
    ],
    look: ([config]) => {
      const { provider, providers, model } = config.json();
      const older = provider?.aigrow?.options;
      const newer = providers?.aigrow;
      const key = older?.apiKey ?? newer?.settings?.apiKey;
      return {
        address: older?.baseURL ?? newer?.settings?.baseURL,
        key,
        model: /^aigrow\/(.+)/.exec(model)?.[1],
        keyFile: FROM_FILE.exec(key)?.[1],
        variable: FROM_VARIABLE.exec(key)?.[1] ?? (key ? undefined : newer?.env?.[0]),
      };
    },
  },
  {
    id: 'cline',
    name: 'Cline CLI',
    start: 'cline',
    models: [OPUS],
    found: (c) => c.has('cline'),
    edits: (c, { api, key }) => {
      const data = c.env.CLINE_DATA_DIR || c.join(c.env.CLINE_DIR || c.inHome('.cline'), 'data');
      return [
        {
          file: c.env.CLINE_PROVIDER_SETTINGS_PATH || c.join(data, 'settings', 'providers.json'),
          members: [
            [['version'], 1],
            [['lastUsedProvider'], 'anthropic'],
            [
              ['providers', 'anthropic'],
              {
                settings: { provider: 'anthropic', model: OPUS, baseUrl: `${api}/v1`, apiKey: key },
                updatedAt: new Date().toISOString(),
                tokenSource: 'manual',
              },
            ],
          ],
        },
      ];
    },
    notes: () => ['This is Cline in the terminal. The editor extension has fields of its own.'],
    look: ([file]) => {
      const settings = file.json().providers?.anthropic?.settings ?? {};
      return { address: settings.baseUrl, key: settings.apiKey, model: settings.model };
    },
  },
  {
    id: 'aider',
    name: 'Aider',
    start: 'aider',
    models: [OPUS, SONNET, HAIKU],
    found: (c) => c.has('aider'),
    edits: (c, { api, key }) => {
      const models = c.join(c.own, 'aider.yml');
      return [
        {
          file: models,
          whole: [OPUS, SONNET, HAIKU]
            .map(
              (model) => `- name: anthropic/${model}
  edit_format: diff
  use_repo_map: true
  use_temperature: false
  cache_control: true
  extra_params:
    api_base: ${api}
    api_key: ${key}
    max_tokens: 64000
`
            )
            .join(''),
        },
        {
          file: c.inHome('.aider.conf.yml'),
          block: {
            format: 'yaml',
            place: 'end',
            keys: ['model', 'weak-model', 'cache-prompts', 'model-settings-file'],
            lines: [
              `model: anthropic/${OPUS}`,
              `weak-model: anthropic/${HAIKU}`,
              'cache-prompts: true',
              `model-settings-file: ${yamlQuoted(models)}`,
            ],
          },
        },
      ];
    },
    look: ([, conf]) => {
      const line = (text, name) =>
        new RegExp(`^\\s*${name}:\\s*(["']?)(.*?)\\1\\s*$`, 'm').exec(text)?.[2];
      const model = line(conf.text(), 'model')?.replace(/^\w+\//, '');
      const file = line(conf.text(), 'model-settings-file');
      const models = file ? conf.beside(file).text() : '';
      if (/^\s*api_base:/m.test(models))
        return { address: line(models, 'api_base'), key: line(models, 'api_key'), model };
      return {
        address: line(conf.text(), 'openai-api-base'),
        key: line(conf.text(), 'openai-api-key'),
        model,
      };
    },
  },
  {
    id: 'goose',
    name: 'Goose',
    start: 'goose session',
    models: [OPUS, SONNET],
    readsVariable: true,
    found: (c) => c.has('goose'),
    edits: (c, { api, keyFile }) => {
      const folder = c.windows
        ? c.join(c.appData, 'Block', 'goose', 'config')
        : c.join(c.config, 'goose');
      const provider = {
        name: 'aigrow',
        engine: 'anthropic',
        display_name: 'AIGROW',
        base_url: api,
        models: [OPUS, SONNET].map((name) => ({ name, context_limit: CONTEXT })),
        supports_streaming: true,
        requires_auth: true,
        ...(c.windows
          ? { api_key_env: KEY_VARIABLE }
          : { auth: { command: 'cat', args: [keyFile] } }),
      };
      return [
        {
          file: c.join(folder, 'custom_providers', 'aigrow.json'),
          whole: `${JSON.stringify(provider, null, 2)}\n`,
        },
        {
          file: c.join(folder, 'config.yaml'),
          block: {
            format: 'yaml',
            place: 'end',
            keys: ['active_provider', 'GOOSE_PROVIDER', 'GOOSE_MODEL'],
            lines: ['GOOSE_PROVIDER: aigrow', `GOOSE_MODEL: ${OPUS}`],
          },
        },
      ];
    },
    look: ([provider, config]) => {
      if (!/^(GOOSE_PROVIDER|active_provider):\s*["']?aigrow\b/m.test(config.text())) return {};
      const { base_url: address, auth, api_key_env: variable } = provider.json();
      const model = /^GOOSE_MODEL:\s*["']?([^"'\s]+)/m.exec(config.text())?.[1];
      return { address, keyFile: auth?.args?.[0], variable, model };
    },
  },
  {
    id: 'crush',
    name: 'Crush',
    start: 'crush',
    models: [OPUS, HAIKU],
    readsVariable: true,
    found: (c) => c.has('crush'),
    edits: (c, { api, keyFile }) => {
      const key = c.windows ? `$${KEY_VARIABLE}` : `$(cat ${shellQuoted(keyFile)})`;
      return [
        {
          file: c.join(c.config, 'crush', 'crushrc'),
          block: {
            format: 'shell',
            place: 'end',
            keys: [],
            lines: [
              'provider add aigrow --name AIGROW --type messages \\',
              `  --base-url ${api} --api-key "${key}"`,
              ...[OPUS, HAIKU].map(
                (model) =>
                  `model add aigrow/${model} --context-window ${CONTEXT} --default-max-tokens 16384`
              ),
              `model large aigrow/${OPUS}`,
              `model small aigrow/${HAIKU}`,
            ],
          },
        },
      ];
    },
    look: ([rc]) => {
      const added = /^provider add aigrow\b(?:.*\\\r?\n)*.*/m.exec(rc.text())?.[0] ?? '';
      const file = /\$\(cat '((?:[^']|'\\'')*)'\)/.exec(added)?.[1];
      return {
        address: /--base-url\s+(\S+)/.exec(added)?.[1],
        model: /^model large aigrow\/(\S+)/m.exec(rc.text())?.[1],
        ...(file ? { keyFile: file.replaceAll(`'\\''`, "'") } : { variable: KEY_VARIABLE }),
      };
    },
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    start: 'gemini',
    models: [GEMINI],
    found: (c) => c.has('gemini'),
    refuses: (c, { key }) =>
      c.env.GEMINI_API_KEY &&
      c.env.GEMINI_API_KEY !== key &&
      'GEMINI_API_KEY is set in your shell and wins over its settings: unset it, then run this again',
    edits: (c, { api, key }) => {
      const folder = c.join(c.env.GEMINI_CLI_HOME || c.home, '.gemini');
      // Models it asks for by itself, for a summary and the like. AIGROW has
      // none of them.
      const helpers = ['gemini-3-flash-preview', 'gemini-3-pro-preview', 'flash-lite'];
      return [
        {
          file: c.join(folder, 'settings.json'),
          members: [
            [['security', 'auth', 'selectedType'], 'gemini-api-key'],
            ...helpers.map((model) => [
              [
                'modelConfigs',
                'customOverrides',
                { holds: `{"match":{"model":"${model}"},"modelConfig":{"model":` },
              ],
              { match: { model }, modelConfig: { model: GEMINI } },
            ]),
          ],
        },
        {
          file: c.join(folder, '.env'),
          block: {
            format: 'env',
            place: 'end',
            keys: ['GEMINI_API_KEY', 'GOOGLE_GEMINI_BASE_URL', 'GEMINI_MODEL'],
            lines: [
              `GEMINI_API_KEY=${key}`,
              `GOOGLE_GEMINI_BASE_URL=${api}`,
              `GEMINI_MODEL=${GEMINI}`,
            ],
          },
        },
      ];
    },
    notes: () => [
      'In a project with a .env file of its own, it reads that one alone.',
      'If it says "Unknown model", update it: old versions ask for a model of their own.',
    ],
    look: ([, env], c) => {
      const line = (name) =>
        new RegExp(`^\\s*(?:export\\s+)?${name}=(["']?)(.*?)\\1\\s*$`, 'm').exec(env.text())?.[2];
      const key = line('GEMINI_API_KEY');
      const other = c.env.GEMINI_API_KEY && c.env.GEMINI_API_KEY !== key;
      return {
        address: line('GOOGLE_GEMINI_BASE_URL'),
        key,
        model: line('GEMINI_MODEL'),
        overruled:
          other && 'GEMINI_API_KEY is set in your shell and wins over the key in its settings',
      };
    },
  },
  {
    id: 'qwen-code',
    name: 'Qwen Code',
    start: 'qwen',
    models: [OPUS],
    found: (c) => c.has('qwen'),
    edits: (c, { api, key }) => [
      {
        file: c.inHome('.qwen', 'settings.json'),
        members: [
          [['env', KEY_VARIABLE], key],
          [
            ['modelProviders', 'anthropic', { holds: KEY_VARIABLE }],
            {
              id: OPUS,
              name: `AIGROW ${OPUS}`,
              baseUrl: api,
              envKey: KEY_VARIABLE,
              generationConfig: { contextWindowSize: CONTEXT },
            },
          ],
          [['security', 'auth', 'selectedType'], 'anthropic'],
          [['model', 'name'], OPUS],
        ],
      },
    ],
    look: ([settings]) => {
      const { modelProviders, env, model } = settings.json();
      const list = modelProviders?.anthropic;
      const ours = Array.isArray(list) && list.find((item) => item?.envKey === KEY_VARIABLE);
      return { address: ours?.baseUrl, key: env?.[KEY_VARIABLE], model: model?.name };
    },
  },
  {
    id: 'zed',
    name: 'Zed',
    start: 'zed',
    models: [OPUS, SONNET],
    readsVariable: true,
    found: (c) =>
      c.has('zed') ||
      c.has('zeditor') ||
      (c.windows
        ? c.runs(c.join(c.localAppData, 'Programs', 'Zed', 'Zed.exe'))
        : c.isDirectory('/Applications/Zed.app')),
    edits: (c, { api }) => [
      {
        file: c.windows
          ? c.join(c.appData, 'Zed', 'settings.json')
          : c.join(c.config, 'zed', 'settings.json'),
        members: [
          [
            ['language_models', 'anthropic_compatible', 'aigrow'],
            {
              api_url: api,
              available_models: [OPUS, SONNET].map((name) => ({
                name,
                max_tokens: CONTEXT,
                // Left out, Zed ends an answer at 4,096 tokens.
                max_output_tokens: 32000,
                capabilities: { tools: true, images: false, prompt_caching: true },
              })),
            },
          ],
        ],
      },
    ],
    notes: (c) =>
      c.windows
        ? ['Close Zed and open it again, then choose an aigrow model in its agent panel.']
        : [
            'Zed takes the key from you alone: open its agent settings, choose aigrow and paste it.',
          ],
    look: ([settings], c) => ({
      address: settings.json().language_models?.anthropic_compatible?.aigrow?.api_url,
      ...(c.windows ? { variable: KEY_VARIABLE } : { elsewhere: 'the keychain of your system' }),
    }),
  },
  {
    id: 'continue',
    name: 'Continue',
    start: 'cn',
    models: [OPUS],
    found: (c) => c.has('cn') || c.isDirectory(c.inHome('.continue')),
    refuses: (c) => {
      const folder = c.env.CONTINUE_GLOBAL_DIR || c.inHome('.continue');
      return (
        c.exists(c.join(folder, 'config.json')) &&
        !c.exists(c.join(folder, 'config.yaml')) &&
        'your settings are in config.json, which Continue would stop reading. Move them to config.yaml first'
      );
    },
    edits: (c, { api, key }) => {
      const folder = c.env.CONTINUE_GLOBAL_DIR || c.inHome('.continue');
      const config = c.join(folder, 'config.yaml');
      return [
        {
          file: c.join(folder, '.env'),
          block: {
            format: 'env',
            place: 'end',
            keys: [KEY_VARIABLE],
            lines: [`${KEY_VARIABLE}=${key}`],
          },
        },
        {
          file: config,
          block: {
            format: 'yaml',
            place: 'models',
            keys: [],
            first: ['name: Main Config', 'version: 1.0.0', 'schema: v1'],
            lines: [
              `- name: AIGROW ${OPUS}`,
              '  provider: anthropic',
              `  model: ${OPUS}`,
              `  apiBase: ${api}/v1/`,
              `  apiKey: \${{ secrets.${KEY_VARIABLE} }}`,
              '  roles: [chat, edit, apply]',
              '  capabilities: [tool_use]',
              '  defaultCompletionOptions:',
              '    promptCaching: true',
              `    contextLength: ${CONTEXT}`,
              '    maxTokens: 32000',
            ],
          },
        },
      ];
    },
    look: ([env, config], c, { api }) => ({
      address: [...config.text().matchAll(/^\s*(?:- )?apiBase:\s*["']?([^"'\s#]+)/gm)]
        .map(([, address]) => address)
        .find((address) => address.startsWith(api)),
      key: new RegExp(`^${KEY_VARIABLE}=(["']?)(.*?)\\1\\s*$`, 'm').exec(env.text())?.[2],
    }),
  },
];

/* ── Tools whose settings are inside the app ─────────────────────────────── */

const extension = (id) => (c) =>
  ['.vscode', '.vscode-insiders', '.vscode-oss', '.cursor', '.windsurf'].some((editor) =>
    c.list(c.inHome(editor, 'extensions')).some((name) => name.toLowerCase().startsWith(`${id}-`))
  );

/** No file sets these up, so the values are printed. */
export const APPS = [
  {
    name: 'Cursor',
    guide: 'cursor',
    found: (c) => c.has('cursor') || c.isDirectory(c.inHome('.cursor')),
    where: 'Settings > Models > API Keys',
    values: (api) => [
      ['OpenAI API key', 'your AIGROW key'],
      ['Override OpenAI Base URL', 'on'],
      ['Base URL', `${api}/v1`],
      ['Model', GPT],
    ],
    note: 'On its Free and Plus plans Cursor takes no key of your own.',
  },
  {
    name: 'Cline in your editor',
    guide: 'cline',
    found: extension('saoudrizwan.claude-dev'),
    where: 'the gear icon in the Cline panel',
    values: (api) => [
      ['API Provider', 'Anthropic'],
      ['Anthropic API Key', 'your AIGROW key'],
      ['Use custom base URL', `${api}/v1`],
      ['Model', OPUS.replace('.', '-')],
    ],
  },
  {
    name: 'Kilo Code',
    guide: 'kilo-code',
    found: extension('kilocode.kilo-code'),
    where: 'Settings > Providers > Custom provider',
    values: (api) => [
      ['Provider ID', 'aigrow'],
      ['Provider API', 'OpenAI Compatible'],
      ['Base URL', `${api}/v1`],
      ['API key', 'your AIGROW key'],
    ],
  },
  {
    name: 'Roo Code',
    guide: 'roo-code',
    found: extension('rooveterinaryinc.roo-cline'),
    where: 'the gear icon in the Roo Code panel',
    values: (api) => [
      ['API Provider', 'OpenAI Compatible'],
      ['Base URL', `${api}/v1`],
      ['API Key', 'your AIGROW key'],
      ['Model', OPUS],
    ],
  },
];

/** What any other tool asks for. */
export const ANY_TOOL = (api) => [
  ['Base URL, OpenAI format', `${api}/v1`],
  ['Base URL, Anthropic format', api],
  ['Model', GPT],
  ['API key', 'your AIGROW key'],
];
