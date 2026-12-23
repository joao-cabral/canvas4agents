# @canvas4agents/mcp

The MCP server of [canvas4agents](https://github.com/joao-cabral/canvas4agents): your agent designs
pages and components on a canvas, and you see and edit them live.

**[canvas4agents.dev](https://canvas4agents.dev)** · [GitHub](https://github.com/joao-cabral/canvas4agents) ·
[Live demo](https://canvas4agents.dev/demo/) · [Changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md)

![The agent calls canvas_create and a coffee shop landing page appears in the Studio. Then it calls canvas_apply and the headline changes live.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/agent-creates-a-page.gif)

It works with any MCP client (Claude Code, Codex, Cursor, Claude Desktop, ChatGPT, VS Code, Gemini
CLI…). The agent creates artboards (plain HTML), reads them and changes only what you asked, with a
version check: if you edited an artboard in the meantime, its change is refused and it reads it
again. The canvas is saved on your computer, out of Git, unless you
[save it in the project](https://github.com/joao-cabral/canvas4agents#where-your-canvases-live).

**Status: alpha.** Needs Node.js 22 or newer.

## Install

### Claude Code, Codex, Cursor

`--studio` serves the Studio on this machine. The first time the agent creates artboards, your
browser opens on it; the agent also gets the link (`--no-open` to never open the browser).

```sh
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp@latest --studio   # Claude Code
codex mcp add canvas4agents -- npx -y @canvas4agents/mcp@latest --studio    # Codex
```

Cursor (`~/.cursor/mcp.json` or `.cursor/mcp.json`) and other clients with a JSON config:

```json
{
  "mcpServers": {
    "canvas4agents": { "command": "npx", "args": ["-y", "@canvas4agents/mcp@latest", "--studio"] }
  }
}
```

### Claude Desktop and ChatGPT

Both apps show the Studio inside the chat ([MCP Apps](#in-chat-clients-mcp-apps-preview)): a card
in the conversation, and the full Studio in a side panel. Use `--project` with the folder of your
project.

Desktop apps do not load your shell's `PATH`: with Node from nvm, fnm or Volta they cannot find
`npx`. Use the full path `which npx` prints as the command, and put its folder first in `PATH`.

**Claude Desktop**: Settings › Developer › Edit Config opens `claude_desktop_config.json`. Add the
server, then restart the app:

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

**ChatGPT (desktop app)**: Settings › MCP servers (in the Codex area) › add a server:

| Field                 | Value                                                                     |
| --------------------- | ------------------------------------------------------------------------- |
| Name                  | `canvas4agents`                                                           |
| Type                  | STDIO                                                                     |
| Command to start      | the full path of `npx`, such as `~/.nvm/versions/node/<version>/bin/npx`  |
| Arguments (one each)  | `-y`, `@canvas4agents/mcp@latest`, `--project`, `/Users/you/work/my-site` |
| Environment variables | `PATH` = `<node bin folder>:/usr/bin:/bin:/usr/sbin:/sbin`                |
| Working directory     | optional: the project folder                                              |

Good to know:

- Keep one canvas4agents server enabled per app. Two servers with the same tools confuse the
  model.
- Desktop apps start servers in `/` or in a hidden folder of their own (the ChatGPT app in
  `~/.codex`): without a folder after `--project`, the project is `~/canvas4agents`.
- To try a local build, use `node` as the command and
  `/path/to/canvas4agents/packages/mcp/dist/cli.js --project /path/to/project` as the arguments.

### OpenCode

Use the [opencode-canvas4agents](https://github.com/joao-cabral/opencode-canvas4agents) plugin: it
puts the Studio in a panel next to the chat. See
[canvas4agents.dev/opencode](https://canvas4agents.dev/opencode/).

### ChatGPT on the web or a remote server

Only for clients that reach servers on the internet. Serve over HTTP through a tunnel and accept
the tunnel's host. Anyone who reaches that host can edit the open artboards, so stop it when done.

```sh
npx -y cloudflared tunnel --url http://localhost:3333
npx -y @canvas4agents/mcp@latest --project ~/work/my-site --http 3333 --allow-host <tunnel host>
# then add https://<tunnel host>/mcp as a custom MCP server
```

## Updates

With `@latest`, npx gets the newest version each time your agent starts the server. While it runs,
the server asks npm once a day whether there is a newer one; the Studio then shows a notice with
how to update for your install, and the agent tells you once. **Dismiss** hides it until the next
version. It never updates itself while your agent works.

The check only reads the package's public versions from `registry.npmjs.org`. Turn it off with
`--no-update-check` or the `NO_UPDATE_NOTIFIER=1` environment variable.

## Review links

**Share**, in the Studio, makes a link to the artboards you choose, on `app.canvas4agents.dev`:

- Anyone with the link sees those artboards, your name and the comments. To comment, people sign in
  with Google or GitHub.
- The link keeps the version you sent until you choose **Update link**.
- While the Studio is open, the comments come to your canvas and your replies and resolves go back.
  Your agent can read them; its own replies stay on your machine.
- **Stop sharing** deletes the link, its designs and its comments from the service. Your copy of the
  comments stays on your machine.

Comments of a link are kept for you only, in `~/.canvas4agents/review-comments/`, never in the
project. `CANVAS4AGENTS_HOME` changes the folder.

Nothing is sent to the service until you sign in from Share. Set the environment variable
`CANVAS4AGENTS_REVIEW_URL=off` to remove the button, or to an address to use another service, such as
a local one. With `--http`, Share is always off. What the service keeps is in the
[privacy policy](https://canvas4agents.dev/privacy/).

## Modes and flags

| Command                | What it serves                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| `--studio [<folder>]`  | A project's canvas files, with the Studio app on this machine (implies `--project` and `--live`).    |
| `--project [<folder>]` | A project's canvas files. The Studio is offered as an MCP App.                                       |
| `--project --live`     | The same, shown live in a browser editor of your own (`canvas4agents/react`).                        |
| `--live`               | Artboards open in a browser editor (the [online demo](https://canvas4agents.dev/demo/) or your app). |
| `--dir <folder>`       | The `.html` files in a folder.                                                                       |

Without a folder, `--project` and `--studio` use the current one. The canvas is in
`~/.canvas4agents/projects/`, the same for every session and Git worktree of the project, or in the
project's `.canvas4agents/` when it has one there. The Studio's menu of canvas files says where it is
and moves it (not over `--http`). The server prints the folder when it starts.

| Flag                    | What it does                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `--folder <path>`       | Keep the canvas in this folder of the project, always.                                     |
| `--studio-port <n>`     | The Studio's port. Default: a free one.                                                    |
| `--no-open`             | With `--studio`: never open the browser.                                                   |
| `--no-app`              | No MCP App (no `canvas_open`, `canvas_studio` or `ui://` resource).                        |
| `--app-domain <origin>` | Another https origin artboards in the MCP App may load from (repeatable).                  |
| `--no-app-on-create`    | Only `canvas_open` shows the MCP App, not `canvas_create`.                                 |
| `--no-design-check`     | No built-in design check of what the agent writes.                                         |
| `--app-display <mode>`  | How the host should first show the app: `fullscreen` (default) or `inline`. A hint.        |
| `--port <n>`            | The live WebSocket's port. Default 4747.                                                   |
| `--allow-origin <url>`  | A page origin allowed to connect in live mode (repeatable). Default: any localhost origin. |
| `--http <port>`         | Serve MCP over streamable HTTP at `http://127.0.0.1:<port>/mcp` instead of stdio.          |
| `--allow-host <host>`   | With `--http`: another Host header to accept (repeatable), such as a tunnel's.             |
| `--no-update-check`     | Do not ask npm whether there is a newer version (see [Updates](#updates)).                 |

`npx -y @canvas4agents/mcp@latest --help` lists them all.

## Tools

| Tool                    | What it does                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `canvas_list`           | Lists the canvas files and their artboards: id, name, group, version, who edited last.                    |
| `canvas_read`           | Returns an artboard's current HTML and its `version`.                                                     |
| `canvas_describe`       | A short outline of an artboard with element ids; without an id, the file's layout.                        |
| `canvas_apply`          | Changes part of an artboard with selector-based operations. Needs `baseVersion`; all or nothing.          |
| `canvas_create`         | Creates artboards: one page or component, or 2 to 4 proposals with a `group`, `basedOn` a current design. |
| `canvas_comments`       | Lists the comments people pinned to elements.                                                             |
| `canvas_reply_comment`  | Replies to a comment, for example to say what changed.                                                    |
| `canvas_components`     | Lists the project's components (`data-component="Name"`) to reuse.                                        |
| `canvas_capture`        | An image of an artboard as the Studio draws it (the Studio must be open).                                 |
| `canvas_design_context` | The project's `DESIGN.md` and `PRODUCT.md`, summarized (`--project`, `--studio`).                         |
| `canvas_arrange`        | Moves artboards and rows of a file's layout, with a version check (`--project`, `--studio`).              |
| `canvas_export`         | Writes PNG, SVG, PDF, HTML, component code, GIF, WebP or MP4 files (`--project`, `--studio`, `--dir`).    |
| `canvas_open`           | Shows the Studio in the chat (MCP App).                                                                   |
| `canvas_studio`         | The tool the Studio in the chat calls. App-only: hosts keep it from the model.                            |

Then ask: _"Change the coffee shop headline to 'Fresh every morning'"_. The agent describes the
artboard, sends `{ op: 'setText', nodeId: '1.0.1', content: 'Fresh every morning' }` with the
version it read, and the artboard changes in the Studio as one undo step. If you edited it in the
meantime, the write is refused with a `conflict` and the agent reads it again.

### Export

With `--project`, `--studio` or `--dir`, `canvas_export` writes files the user asked for into the
project folder (default `.canvas4agents/exports/`; `path` picks another folder inside the project)
or, where the user asked ("save it on my Desktop"), outside it: an absolute or `~` `path` names a
folder that exists (`~/Desktop`) or one file whose extension is the format's
(`~/Desktop/home.png`; one file only, a combined PDF included). A file there is never replaced
unless `overwrite: true`; in a folder the new one is numbered. Over `--http` exports stay inside
the project. An agent's call never opens a dialog. `format` `png` (`scale` 1 or 2, default 2; `transparent` with a
`nodeId`), `svg`, `pdf` (one file with a page per artboard, or one each with `combine: false`) or
`html`; `id` (and `nodeId` for one element), `artboards`, or every artboard of the file. HTML is
read from the files; PNG, SVG and PDF are drawn by the open editor (the Studio), so they need it
connected, like `canvas_capture`. A file of the same name is kept: the new one gets `-2`, `-3`…
before the extension (`overwrite: true` replaces it), and the result gives the paths written.
With `--studio`, the Studio's Export menu saves where the person picks (**Save as…**, the default:
the browser's save dialog in Chrome and Edge, else a download to Downloads) or in the same
folder (**In the project**), lists the recent exports, and opens one or shows it in Finder,
Explorer or the file manager.

## In chat clients (MCP Apps), preview

![A chat conversation shows a card with the canvas artboards. The user clicks the Home artboard and the full Studio opens in a side panel next to the chat.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/studio-in-a-chat.gif)

With `--project` or `--studio`, the server also offers the Studio as an
[MCP App](https://modelcontextprotocol.io/extensions/overview), shown inside chat clients that support them:

- `canvas_open` (`file`: a slug or name) and `canvas_create` show the View. In the host, that is
  the card in the chat or the side panel. `canvas_open`'s description names the project's folder
  and its result lists the project's files (a file that does not exist is refused with them), so
  a model with two canvas4agents servers opens the one that holds the canvas asked for.
- `canvas_studio` is the tool the View calls (`{ op, ...args }`, the ops of `createStudioBackend`).
  It is marked app-only, so hosts that honor that keep it from the model.
- `ui://canvas4agents/<project>/studio-<version>-<hash>.html` is the View, one HTML file
  (`<project>`: the project's key, so two servers on other projects never share an address;
  `<hash>`: of its HTML, so a host that caches by address loads a rebuilt View; any older address
  still reads the current one). The HTML names its project (`<meta
  name="canvas4agents-project">`), and `canvas_create`'s result does too: the View shows that
  project, and when the server answering it serves another one (the host reached another
  canvas4agents connector) it says so instead of showing an empty canvas.

**The View is the Studio.** In the chat it is a card that is a piece of the canvas: every artboard
of the file at one scale, in a row that scrolls sideways and starts at the one edited last, with
the file (a menu of the others), **Open**, and what the agent did last (or is doing) as floating
pills. A click on an artboard opens the Studio on it. In full screen (Claude Desktop's side panel, a host's full
view) it is the whole Studio: pages, the inspector, comments, "Keep this", Export. Edits are saved
to the canvas files through `canvas_studio`, with the same version check as the browser Studio, so an
edit never overwrites a change the agent made in the meantime.

The person can talk to the agent from there:

- **A comment that mentions `@Agent`** (or with "Send to Agent" checked), **Chat** on an element or
  an artboard, and the Design menu send a note to the chat (`ui/message`): the chat starts a turn
  with it. Chat first opens a field next to the element or artboard ("Ask the agent about this… or
  type in the chat"): the message is what the person types, then what they point at; an empty
  field sends nothing, Escape closes it. Notes sent together, or while the chat waits, go as one
  message. Claude asks the person to allow each message; the Studio says so in its status line.
- **The selection and the comments left on the canvas** go to the model's context
  (`ui/update-model-context`): in the person's next message, "this" is the selected element.
- **Export** (Save as…) saves through the chat's own save dialog (`ui/download-file`) when the
  host offers it. Else the server, which runs on the person's machine over stdio, shows the
  system's save dialog (macOS, Windows, Linux with zenity or kdialog), brought to the front,
  opening in the folder chosen last for the project (else `~/Downloads`), and writes the file
  there; closing it saves nothing. Without a dialog (over `--http`, SSH, no display), the file
  goes to the project's export folder and the status line says where, with Show in Finder or
  Explorer. **In the project** in the Export menu always saves there.

Each of these is used only when the host offers it. Without `ui/message`, a note waits in the
context for the next message; without either, the Studio hides its chat actions.

**Zoom keys and pinch zoom the canvas.** A host that zooms the whole View on Cmd/Ctrl + = / −,
Cmd/Ctrl + wheel or a pinch (an app that embeds it in its own browser engine) would make the whole
Studio bigger or smaller. The View undoes that page zoom: the Studio stays at 100% and the canvas
zooms by the same step instead, around the pointer (see the page zoom shell in
`@canvas4agents/studio`). It needs nothing from the host and changes nothing while the page is
at 100%.

The agent's activity (what it is creating or editing) shows on the canvas: the View reads it
every second. With it come the agent's **captures**: `canvas_capture` works while the Studio is
open in the chat (it draws the artboard and sends the image back); when it is not open, the tool
says to show it with `canvas_open` and open it. **Comment replies** the agent writes show in the
Studio as they are saved.

### Options

The app is offered to every client. Some hosts show MCP Apps without declaring that they do, and
clients without them ignore it: they get the tools' text as before.

- **Turn it off:** `--no-app`.
- **More sources for artboards:** `--app-domain <https origin>` (repeatable). An artboard inside
  the View can only load fonts, images and scripts from the listed domains: common CDNs and image
  hosts are in.
- **`--no-app-on-create`:** only `canvas_open` shows the View.
- **`--app-display inline`:** asks the host to show the View in the chat first, instead of
  fullscreen. It is only a hint.

With `--studio`, `canvas_create` opens the browser Studio only for a client that has not shown the
View. A host that shows MCP Apps without saying so (as Claude Desktop does) gets a browser tab on
the first `canvas_create`. Use `--project` there: the Studio is the App.

## Design skill

`@canvas4agents/mcp` ships an agent skill, `canvas4agents-design` (Agent Skills format), that
tells the agent how to design on the canvas: read the project's brief, reuse its components, fix
the design check, and use the Craft and Impeccable design skills with the canvas tools when the
user has them. Copy it into your agent's skills folder:

```sh
npx -y @canvas4agents/mcp@latest install-skill --claude   # Claude Code: ~/.claude/skills/
npx -y @canvas4agents/mcp@latest install-skill --codex    # Codex: ~/.agents/skills/
npx -y @canvas4agents/mcp@latest install-skill --claude --project   # this project: .claude/skills/
npx -y @canvas4agents/mcp@latest install-skill --dir <skills folder> # any other agent
```

It never replaces a copy without `--force`; with no target it prints where it would go. A host
can load it from the package (`node_modules/@canvas4agents/mcp/skills/canvas4agents-design`,
exported as `@canvas4agents/mcp/skills/*`), and clients without skills get it as the MCP prompt
`canvas4agents-design`.

The skill's Craft adapter (`references/craft-adapter.md`) follows the format of the adapters of
[Craft](https://github.com/diego3g/craft) (MIT) and also guides the commands of
[Impeccable](https://github.com/pbakaus/impeccable) (Apache-2.0). Both are third-party skills the
user installs; canvas4agents ships neither.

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

`startLiveHub` takes local pages only (`allowedOrigins` to name others; another origin is refused
at the upgrade). A host that gives each panel one project passes `allowedProjects(request, url)`:
read at the WebSocket upgrade (a panel token in the URL, such as `/<token>/live`), it binds the
connection to those project keys, and a connection that names another project, an unknown one or
none is closed with code `4003` after an `error` message, and gets only its projects' activity.
See [One project per page](https://github.com/joao-cabral/canvas4agents/tree/main/packages/studio#one-project-per-page).

## License

MIT
