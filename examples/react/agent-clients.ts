// How to add the canvas4agents MCP server to each agent client, for the demo's "Connect agent"
// dialog. Every local client runs the same command; only where it goes changes.

export const MCP_PACKAGE = '@canvas4agents/mcp@alpha'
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
}

/** `npx` arguments that start the server for a page at `origin` (localhost needs no flag). */
export function serverArgs(origin: string, local: boolean): string[] {
  return ['-y', MCP_PACKAGE, '--live', ...(local ? [] : ['--allow-origin', origin])]
}

const shell = (args: readonly string[]) =>
  args.map((arg) => (/^[\w@./:=-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`)).join(' ')

const json = (value: unknown) => JSON.stringify(value, null, 2)

/** The `mcpServers` shape most clients read. */
const mcpServers = (args: readonly string[]) =>
  json({ mcpServers: { canvas4agents: { command: 'npx', args } } })

const restart = 'Restart it (or reload its MCP servers), then ask it to edit an artboard here.'

export const AGENT_CLIENTS: readonly AgentClient[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    steps: (args) => [
      { text: 'Run in your terminal:', code: `claude mcp add canvas4agents -- npx ${shell(args)}` },
      { text: 'Start a new Claude Code session and ask it to edit an artboard here.' },
    ],
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    steps: (args) => [
      {
        text: 'Open Settings → Developer → Edit Config and add this to claude_desktop_config.json:',
        code: mcpServers(args),
      },
      { text: restart },
    ],
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    steps: (args) => [
      {
        text: 'Add this to opencode.json (in your project, or ~/.config/opencode/ for every project):',
        code: json({
          $schema: 'https://opencode.ai/config.json',
          mcp: { canvas4agents: { type: 'local', command: ['npx', ...args], enabled: true } },
        }),
      },
      { text: restart },
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    steps: (args) => [
      { text: 'Run in your terminal:', code: `codex mcp add canvas4agents -- npx ${shell(args)}` },
      { text: 'Start a new Codex session and ask it to edit an artboard here.' },
    ],
  },
  {
    id: 'cursor',
    name: 'Cursor',
    steps: (args) => [
      {
        text: 'Add this to ~/.cursor/mcp.json (or .cursor/mcp.json in your project):',
        code: mcpServers(args),
      },
      { text: restart },
    ],
  },
  {
    id: 'vscode',
    name: 'VS Code',
    steps: (args) => [
      {
        text: 'Add this to .vscode/mcp.json in your project:',
        code: json({ servers: { canvas4agents: { type: 'stdio', command: 'npx', args } } }),
      },
      {
        text: 'Start the server from the file (Start above its name), then use Copilot in agent mode.',
      },
    ],
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    steps: (args) => [
      {
        text: 'In the agent panel, open ⋯ → MCP Servers → Manage MCP Servers → View raw config and add:',
        code: mcpServers(args),
      },
      { text: 'Refresh the installed servers, then ask the agent to edit an artboard here.' },
    ],
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    steps: (args) => [
      { text: 'Add this to ~/.gemini/settings.json:', code: mcpServers(args) },
      { text: restart },
    ],
  },
  {
    id: 'windsurf',
    name: 'Windsurf',
    steps: (args) => [
      { text: 'Add this to ~/.codeium/windsurf/mcp_config.json:', code: mcpServers(args) },
      { text: restart },
    ],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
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
      {
        text: 'Clients that take a URL instead: start it with --http and connect to its /mcp endpoint:',
        code: `npx ${shell([...args, '--http', String(HTTP_PORT)])}\n# http://127.0.0.1:${HTTP_PORT}/mcp`,
      },
    ],
  },
]
