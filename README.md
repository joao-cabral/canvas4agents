# canvas4agents

[![npm](https://img.shields.io/npm/v/@canvas4agents/mcp?label=%40canvas4agents%2Fmcp&color=c6f135&labelColor=18181b)](https://www.npmjs.com/package/@canvas4agents/mcp)
[![CI](https://github.com/joao-cabral/canvas4agents/actions/workflows/ci.yml/badge.svg)](https://github.com/joao-cabral/canvas4agents/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-a1a1aa?labelColor=18181b)](LICENSE)

**Design with your AI agent on one canvas.** The agent creates pages and components. You see
them live, edit them by hand and comment, and neither of you overwrites the other.

**[canvas4agents.dev](https://canvas4agents.dev)** · [Live demo](https://canvas4agents.dev/demo/) ·
[Quick start](#quick-start) · [Docs](#packages) · [Changelog](CHANGELOG.md)

![The agent calls canvas_create and a coffee shop landing page appears in the Studio. Then it calls canvas_apply and the headline changes live.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/agent-creates-a-page.gif)

## What it is

canvas4agents gives a coding or chat agent a canvas to design on. It has two parts:

- **An MCP server** with canvas tools. The agent creates artboards (pages and components as
  plain HTML), reads them and changes only the part you asked for.
- **The Studio**, a canvas app that shows those artboards. It runs on your machine, in a browser
  tab or inside the chat. You edit text, styles and layout by hand, sketch, comment and pick
  between proposals.

The agent reads the current version before every change. If you edited the artboard in the
meantime, its change is refused and it reads it again, so your edits stay. Every artboard runs in
a sandboxed iframe, so the HTML an agent writes stays away from the app.

It works with any MCP client. The canvas is saved on your computer as plain HTML files,
out of Git unless you choose to [save it in the project](#where-your-canvases-live).

**Status: alpha.** It works today, and APIs may change before 1.0.

## Quick start

You need Node.js 22 or newer.

### Claude Code, Codex, Cursor

Add the server with `--studio`. The first time the agent creates artboards, your browser opens
the Studio on them. The agent also gets the link.

```sh
# Claude Code
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp@latest --studio

# Codex
codex mcp add canvas4agents -- npx -y @canvas4agents/mcp@latest --studio
```

Cursor (`~/.cursor/mcp.json`, or `.cursor/mcp.json` in your project) and other clients with a
JSON config:

```json
{
  "mcpServers": {
    "canvas4agents": { "command": "npx", "args": ["-y", "@canvas4agents/mcp@latest", "--studio"] }
  }
}
```

Then start a new session and ask: _"Design a landing page for my coffee shop."_ The canvas belongs
to the project the agent works in: every session of that project opens the same one.

### Claude Desktop and ChatGPT

Both apps show the Studio inside the chat (an [MCP App](#the-studio-inside-a-chat), preview): a
card in the conversation that opens the full Studio in a side panel. Use `--project` with the
folder of your project, and `@latest` so npx does not reuse an old cached version.

Desktop apps do not load your shell's `PATH`. If you installed Node with nvm, fnm or Volta, they
cannot find `npx`. Run `which npx` in a terminal: use that full path as the command, and put its
folder first in `PATH` (npx needs `node` next to it).

#### Claude Desktop

Settings › Developer › Edit Config opens `claude_desktop_config.json`. Add the server, then
restart the app:

```json
{
  "mcpServers": {
    "canvas4agents": {
      "command": "/Users/you/.nvm/versions/node/v22.12.0/bin/npx",
      "args": ["-y", "@canvas4agents/mcp@latest", "--project", "/Users/you/work/my-site"],
      "env": { "PATH": "/Users/you/.nvm/versions/node/v22.12.0/bin:/usr/bin:/bin:/usr/sbin:/sbin" }
    }
  }
}
```

#### ChatGPT (desktop app)

Open Settings › MCP servers (in the Codex area) and add a server:

| Field                 | Value                                                                     |
| --------------------- | ------------------------------------------------------------------------- |
| Name                  | `canvas4agents`                                                           |
| Type                  | STDIO                                                                     |
| Command to start      | the full path of `npx`, such as `~/.nvm/versions/node/<version>/bin/npx`  |
| Arguments (one each)  | `-y`, `@canvas4agents/mcp@latest`, `--project`, `/Users/you/work/my-site` |
| Environment variables | `PATH` = `<node bin folder>:/usr/bin:/bin:/usr/sbin:/sbin`                |
| Working directory     | optional: the project folder                                              |

Then ask for a page: ChatGPT shows the Studio as an app in a side panel, as Claude Desktop does.

Good to know:

- Keep one canvas4agents server enabled per app. Two servers with the same tools confuse the
  model.
- Without a folder after `--project`, the project is `~/canvas4agents` (desktop apps start
  servers in `/` or in a folder of their own).
- ChatGPT on the web, or a server on another machine, needs a tunnel: see
  [@canvas4agents/mcp](packages/mcp/README.md#chatgpt-on-the-web-or-a-remote-server).

### OpenCode

The [opencode-canvas4agents](https://github.com/joao-cabral/opencode-canvas4agents) plugin puts
the Studio in a panel next to the chat in OpenCode Desktop. Add it to
`~/.config/opencode/opencode.json`:

```json
{
  "plugins": ["opencode-canvas4agents"]
}
```

OpenCode Desktop asks you to enable it. See [canvas4agents.dev/opencode](https://canvas4agents.dev/opencode/)
for the details.

### The design skill (optional)

The server ships an agent skill, `canvas4agents-design`, that tells the agent how to design on
the canvas: read the project's brief, reuse its components, and fix what the design check finds.

```sh
npx -y @canvas4agents/mcp@latest install-skill --claude   # Claude Code: ~/.claude/skills/
npx -y @canvas4agents/mcp@latest install-skill --codex    # Codex: ~/.agents/skills/
```

Clients without skills get it as the MCP prompt `canvas4agents-design`.

## What you can do

### Pick between proposals

Ask for options and the agent creates two or more proposals side by side. **Keep this** keeps one
and deletes the others. You can undo right after.

When the proposals change a design that is already on the canvas, it stays beside them, marked
**Current**, and a caption under each proposal says what changes.

![The agent creates two hero proposals side by side. The user clicks Keep this on Proposal B and confirms, and Proposal A is deleted.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/proposals-keep-this.gif)

### Design a screen for every platform

Ask for a screen on iOS, Android, Web, macOS, Windows or Linux. The versions share one frame, each
in its device. When one changes, the frame says which are behind: ask the agent to update them, or
say they are fine as they are.

### Point at an element and ask

Comment on an element and mention `@Agent`. The agent reads the comment, changes that element and
replies in the thread.

![The user leaves a comment on the headline: "@Agent make the headline shorter and warmer". The agent changes the headline and replies in the comment thread.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/comment-to-the-agent.gif)

### Edit by hand

Double-click to edit text, or use the inspector for styles. The agent sees the artboard was
edited by a human and builds on your version.

![The user rewrites the headline by hand. The agent lists the artboard, sees it was edited by a human, reads the new text and changes only the button.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/hand-edit.gif)

### Share a link for review

**Share** makes a link to the artboards you choose. Anyone with the link sees them; people sign in
with Google or GitHub to comment. While the Studio is open, their comments come to your canvas,
where the agent can read them, and your replies go back. Nothing is sent until you sign in from
Share. See [Review links](packages/mcp/README.md#review-links) and the
[privacy policy](https://canvas4agents.dev/privacy/).

### The Studio inside a chat

In chat apps that support MCP Apps, the result of `canvas_create` is a card in the conversation:
a piece of the canvas. A click opens the full Studio in a side panel, with the same tools as in
the browser. This is a preview: hosts differ in what they support.

![A chat conversation shows a card with the canvas artboards. The user clicks the Home artboard and the full Studio opens in a side panel next to the chat.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/studio-in-a-chat.gif)

### And also

- **Sketch to point**: press P and draw on an artboard. The agent reads your sketch as
  instructions on what lies under it.
- **Components**: mark elements with `data-component="Name"` on a "Components" canvas file. The
  agent reuses them, and they show in the Insert panel.
- **Design brief**: a `DESIGN.md` (and `PRODUCT.md`) at the project root is the agent's brief.
- **Export**: PNG, SVG, PDF, HTML, component code, or the animation as GIF, WebP, MP4 or SVG, from the Studio or by the agent (`canvas_export`).
- **Arrange**: drag artboards by their name, or ask the agent to lay them out.

## Where your canvases live

On your computer, one folder per project, out of Git:

```
~/.canvas4agents/projects/
└── my-site-3f9a1c0b7d2e/
    ├── project.json          the project it belongs to
    ├── files.json            the canvas files and their order
    ├── files/
    │   ├── main/             one canvas file ("Main")
    │   │   ├── home.html     one artboard = one HTML file
    │   │   ├── canvas.json   names, groups, widths and layout
    │   │   └── comments.json
    │   └── components/       the "Components" file, if you have one
    ├── .trash/               what "Keep this" removed, for Undo
    └── settings.json         where Save as… saved last, on this machine
```

Every session and every Git worktree of the project opens the same canvas, and it stays when a
worktree is deleted. Each folder of a monorepo has its own. `CANVAS4AGENTS_HOME` changes
`~/.canvas4agents`.

**A project that already has a canvas in `.canvas4agents/`** keeps it there: nothing moves by itself.

**To share the canvas with your team, or give it history**, save it in the project: in the Studio,
open the menu of the canvas files (its name, top left), choose **Saved on this computer…** and then
**Save in the project**. The canvas moves to `.canvas4agents/` and goes to Git when you commit it; a
`.gitignore` there leaves out what only matters on your machine. In a Git worktree it goes to the
main one, so all of them still show it. **Keep on this computer**, in the same menu, moves it back.

Two things are elsewhere: files you export **In the project** go to `.canvas4agents/exports/` in the
project, and comments that others write through a review link are kept for you only, in
`~/.canvas4agents/review-comments/`.

If you move or rename a project's folder, its canvas on this computer no longer finds it. Look for
the old path in the `project.json` files, and copy `files.json` and `files/` from there to
`.canvas4agents/` in the project's new folder.

`--folder <path>` keeps the canvas in a folder of the project that you choose, always.

## Packages

| Package                                          | What it is for                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| [`@canvas4agents/mcp`](packages/mcp)             | The MCP server you add to your agent: the canvas tools, the Studio app and the MCP App. Start here. |
| [`@canvas4agents/studio`](packages/studio)       | The Studio and its local server, for hosts that embed it (an app, an IDE panel, a plugin).          |
| [`@canvas4agents/workspace`](packages/workspace) | A project's canvas files on disk: artboards, comments, trash and an index (Node).                   |
| [`canvas4agents`](packages/canvas4agents)        | The core library: sandboxed artboards, React components, the agent contract and export.             |

Each package's README is its reference. To put the canvas in your own app:

```sh
npm install canvas4agents
```

```tsx
import { ArtboardCanvas, createCanvasCopy, useCanvasEditor } from 'canvas4agents/react'
import 'canvas4agents/react/styles.css'

const copy = createCanvasCopy('en', { assistantName: 'Agent' })

function Editor({ artboards, save }) {
  const editor = useCanvasEditor({ artboards, copy, onChange: save })
  return <ArtboardCanvas editor={editor} canvasId="my-project" />
}
```

See [canvas4agents](packages/canvas4agents/README.md) for the React components, the agent
contract (`canvas4agents/agent`), the layout and export.

## Develop

```sh
npm install
npm run dev:studio # examples/studio, the online demo (add ?live=1 to connect an agent)
npm run dev:react  # examples/react: the canvas in your own app
npm run dev        # examples/basic
npm run check      # typecheck, lint, tests and build, as in CI
```

To try a local build in an agent, point it at `node packages/mcp/dist/cli.js --studio`. See
[CONTRIBUTING](CONTRIBUTING.md).

## Links

- Website: [canvas4agents.dev](https://canvas4agents.dev) ·
  [OpenCode plugin](https://canvas4agents.dev/opencode/) ·
  [Live demo](https://canvas4agents.dev/demo/)
- [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Memory benchmark](bench/README.md)
- Issues: [github.com/joao-cabral/canvas4agents/issues](https://github.com/joao-cabral/canvas4agents/issues)

## License

[MIT](LICENSE)
