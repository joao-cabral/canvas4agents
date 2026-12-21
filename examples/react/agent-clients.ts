// How to add the canvas4agents MCP server to each agent client, for the demo's "Connect agent"
// dialog. Every local client runs the same command; only where it goes changes.

// Before 1.0 every release, alphas included, goes to the `latest` dist-tag (see release.yml).
export const MCP_PACKAGE = '@canvas4agents/mcp@latest'
/** The port ChatGPT's tunnel forwards to (MCP over HTTP). */
export const HTTP_PORT = 3333

export type AgentClientStep = {
  /** What to do, in one sentence. */
  text: string
  /** Code to paste, if any. */
  code?: string
}

export type AgentClient = {
  id: string
  name: string
  steps: (args: readonly string[]) => AgentClientStep[]
  /** False when an agent on the machine cannot do the setup (it happens outside the machine). */
  agentSetup?: false
}

/** `npx` arguments that start the server for a page at `origin` (localhost needs no flag). */
export function serverArgs(origin: string, local: boolean): string[] {
  return ['-y', MCP_PACKAGE, '--live', ...(local ? [] : ['--allow-origin', origin])]
}

const shell = (args: readonly string[]) =>
  args.map((arg) => (/^[\w@./:=-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`)).join(' ')

const json = (value: unknown) => JSON.stringify(value, null, 2)

type Launch = { command: string; args: string[] }

const npx = (args: readonly string[]): Launch => ({ command: 'npx', args: [...args] })
/** On Windows `npx` is a .cmd, which an MCP client can only start through `cmd /c`. */
const windowsNpx = (args: readonly string[]): Launch => ({
  command: 'cmd',
  args: ['/c', 'npx', ...args],
})

/** The `mcpServers` shape most clients read. */
const mcpServers = (launch: Launch) => json({ mcpServers: { canvas4agents: launch } })

const WINDOWS = 'On Windows, use this instead:'

/** A client configured by a JSON file: the file's content, then its Windows variant. */
const configSteps =
  (text: string, config: (launch: Launch) => string) => (args: readonly string[]) => [
    { text, code: config(npx(args)) },
    { text: WINDOWS, code: config(windowsNpx(args)) },
  ]

const restart = 'Restart it (or reload its MCP servers), then ask it to edit an artboard here.'

export const AGENT_CLIENTS: readonly AgentClient[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    steps: (args) => [
      { text: 'Run in your terminal:', code: `claude mcp add canvas4agents -- npx ${shell(args)}` },
      {
        // `add-json` avoids the `--` that some Windows shells swallow.
        text: 'On Windows, run this instead (in Git Bash, put MSYS_NO_PATHCONV=1 in front):',
        code: `claude mcp add-json canvas4agents '${JSON.stringify({ type: 'stdio', ...windowsNpx(args) })}'`,
      },
      { text: 'Start a new Claude Code session and ask it to edit an artboard here.' },
    ],
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    steps: (args) => [
      ...configSteps(
        'Open Settings → Developer → Edit Config and add this to claude_desktop_config.json:',
        mcpServers,
      )(args),
      { text: restart },
    ],
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    steps: (args) => [
      ...configSteps(
        'Add this to opencode.json (in your project, or ~/.config/opencode/ for every project):',
        (launch) =>
          json({
            $schema: 'https://opencode.ai/config.json',
            mcp: {
              canvas4agents: {
                type: 'local',
                command: [launch.command, ...launch.args],
                enabled: true,
              },
            },
          }),
      )(args),
      { text: restart },
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    steps: (args) => {
      const windows = windowsNpx(args)
      return [
        {
          text: 'Run in your terminal:',
          code: `codex mcp add canvas4agents -- npx ${shell(args)}`,
        },
        {
          text: 'On Windows, add this to ~/.codex/config.toml instead:',
          code: `[mcp_servers.canvas4agents]\ncommand = "${windows.command}"\nargs = ${JSON.stringify(windows.args)}`,
        },
        { text: 'Start a new Codex session and ask it to edit an artboard here.' },
      ]
    },
  },
  {
    id: 'cursor',
    name: 'Cursor',
    steps: (args) => [
      ...configSteps(
        'Add this to ~/.cursor/mcp.json (or .cursor/mcp.json in your project):',
        mcpServers,
      )(args),
      { text: restart },
    ],
  },
  {
    id: 'vscode',
    name: 'VS Code',
    steps: (args) => [
      ...configSteps('Add this to .vscode/mcp.json in your project:', (launch) =>
        json({ servers: { canvas4agents: { type: 'stdio', ...launch } } }),
      )(args),
      {
        text: 'Start the server from the file (Start above its name), then use Copilot in agent mode.',
      },
    ],
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    steps: (args) => [
      ...configSteps(
        'In the agent panel, open ⋯ → MCP Servers → Manage MCP Servers → View raw config and add:',
        mcpServers,
      )(args),
      { text: 'Refresh the installed servers, then ask the agent to edit an artboard here.' },
    ],
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    steps: (args) => [
      ...configSteps('Add this to ~/.gemini/settings.json:', mcpServers)(args),
      { text: restart },
    ],
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    steps: (args) => [
      ...configSteps('Add this to ~/.codeium/windsurf/mcp_config.json:', mcpServers)(args),
      { text: restart },
    ],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    agentSetup: false,
    steps: (args) => [
      {
        text: 'ChatGPT only reaches servers on the internet. Open a tunnel to your machine and note the host of the https URL it prints:',
        code: `npx -y cloudflared tunnel --url http://localhost:${HTTP_PORT}`,
      },
      {
        text: 'In another terminal, start the server over HTTP, with that host in place of YOUR-HOST:',
        code: `npx ${shell([...args, '--http', String(HTTP_PORT), '--allow-host', 'YOUR-HOST.trycloudflare.com'])}`,
      },
      {
        text: 'On chatgpt.com/plugins, choose + → Add custom MCP server and enter https://YOUR-HOST.trycloudflare.com/mcp.',
      },
      {
        text: 'Anyone with that URL can edit the artboards open here: stop both commands when you are done.',
      },
    ],
  },
  {
    id: 'custom',
    name: 'Other',
    steps: (args) => [
      {
        text: 'Any MCP client: add a stdio server named canvas4agents that runs',
        code: `npx ${shell(args)}`,
      },
      { text: 'On Windows, run it through cmd:', code: `cmd /c npx ${shell(args)}` },
      {
        text: 'Clients that take a URL instead: start it with --http and connect to its /mcp endpoint:',
        code: `npx ${shell([...args, '--http', String(HTTP_PORT)])}\n# http://127.0.0.1:${HTTP_PORT}/mcp`,
      },
    ],
  },
]

/**
 * A prompt that asks an agent on the user's machine to do the setup of `client` itself: the same
 * steps a person follows, the Windows variants included, and what to report back. Undefined when
 * the client cannot be set up from the machine.
 */
export function agentPrompt(client: AgentClient, args: readonly string[]): string | undefined {
  if (client.agentSetup === false) return undefined
  const target = client.id === 'custom' ? 'my MCP client' : client.name
  const options = client
    .steps(args)
    .flatMap((step) => (step.code ? [`${step.text}\n\n\`\`\`\n${step.code}\n\`\`\``] : []))
  return [
    `Set up the canvas4agents MCP server in ${target} on this machine, so an agent can edit the canvas4agents page open in my browser.`,
    ...options,
    'Check whether this machine runs Windows and use the matching option. If the config file already lists other MCP servers, add canvas4agents next to them and keep the rest. When you are done, tell me what you changed and what I have to restart.',
  ].join('\n\n')
}
