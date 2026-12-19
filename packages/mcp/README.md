# @canvas4agents/mcp

MCP server for [canvas4agents](https://github.com/joao-cabral/canvas4agents): any MCP client
(Claude Code, Codex, Cursor…) edits HTML documents with selector-based operations and version
checks, so the agent changes only what it was asked and never wipes an edit made by hand.

**Status: alpha.** APIs may change before 1.0.

```sh
# Artboards open in the browser editor (canvas4agents/react with useAgentSession)
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --live

# A project's canvas files on disk (@canvas4agents/workspace), shown live when the editor is open
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --project --live

# The same, with the Studio app on this machine (@canvas4agents/studio): the browser opens on it
# when the agent creates artboards and no Studio is open; the tools give the agent its address
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --studio

# Or the .html files in a folder
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --dir ./pages
```

Other clients with a JSON config:

```json
{
  "mcpServers": {
    "canvas4agents": { "command": "npx", "args": ["-y", "@canvas4agents/mcp", "--live"] }
  }
}
```

Run `npx -y @canvas4agents/mcp --help` for all options (`--folder`, `--studio-port`, `--no-open`, `--port`, `--allow-origin`,
`--http`, `--allow-host`).

Clients that only reach servers on the internet (ChatGPT) need a tunnel: serve over HTTP and accept
the tunnel's host. Anyone who reaches that host can edit the open artboards, so stop it when done.

```sh
npx -y cloudflared tunnel --url http://localhost:3333
npx -y @canvas4agents/mcp --live --http 3333 --allow-host <tunnel host>
# then add https://<tunnel host>/mcp as a custom MCP server
```

Tools: `canvas_list`, `canvas_read`, `canvas_describe`, `canvas_apply` (needs `baseVersion`; all
or nothing), `canvas_create`, `canvas_comments`, `canvas_components` and, with the live editor,
`canvas_capture` and `canvas_reply_comment`; with `--project` or `--studio`, `canvas_design_context`
(the project's DESIGN.md and PRODUCT.md) (from `createCanvasTools` in `canvas4agents/agent`).

## As a library

```ts
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createCanvasMcpServer, createDirectoryStore } from '@canvas4agents/mcp'

const server = createCanvasMcpServer({ store: createDirectoryStore('./pages') })
await server.connect(new StdioServerTransport())
```

Or a project with the live editor and your own hooks:

```ts
import { openProject, toolProject } from '@canvas4agents/workspace'
import { createCanvasMcpServer, startLiveHub } from '@canvas4agents/mcp'

const project = toolProject(await openProject(process.cwd()))
const live = await startLiveHub()
const server = createCanvasMcpServer({
  project,
  live,
  tools: { proposals: 2, editorName: 'the canvas tab' },
  hooks: { openEditor: async (file) => openMyEditor(file.slug) },
})
```

## License

MIT
