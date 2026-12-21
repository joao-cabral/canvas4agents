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

Without a folder, `--project` and `--studio` use the current one. Desktop chat apps (Claude
Desktop and others) start servers in `/`, and some in a hidden folder of their own (the ChatGPT
app in `~/.codex`); there, and in the home folder itself, the project is `~/canvas4agents`. Pass a folder
after the flag (`--studio ~/work/site`) to choose another.

Run `npx -y @canvas4agents/mcp --help` for all options (`--folder`, `--studio-port`, `--no-open`, `--port`, `--allow-origin`,
`--http`, `--allow-host`, `--no-app`, `--app-domain`, `--no-app-on-create`, `--app-display`).

Clients that only reach servers on the internet (ChatGPT) need a tunnel: serve over HTTP and accept
the tunnel's host. Anyone who reaches that host can edit the open artboards, so stop it when done.

```sh
npx -y cloudflared tunnel --url http://localhost:3333
npx -y @canvas4agents/mcp --live --http 3333 --allow-host <tunnel host>
# then add https://<tunnel host>/mcp as a custom MCP server
```

Tools: `canvas_list`, `canvas_read`, `canvas_describe`, `canvas_apply` (needs `baseVersion`; all
or nothing), `canvas_create`, `canvas_comments`, `canvas_reply_comment`, `canvas_components`,
`canvas_capture` (it needs the live editor or the Studio open in the chat, and says where to open it otherwise); with `--project` or `--studio`, `canvas_design_context`
(the project's DESIGN.md and PRODUCT.md) and `canvas_arrange` (moves artboards and rows of a
file's layout, such as A2 right below A, with a version check; `canvas_describe` without an `id`
answers the layout and its `layoutVersion`) (from `createCanvasTools` in `canvas4agents/agent`).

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
in the project through `canvas_studio`, with the same version check as the browser Studio, so an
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

### Claude Desktop

In `claude_desktop_config.json` (Settings › Developer › Edit Config):

```json
{
  "mcpServers": {
    "canvas4agents": {
      "command": "npx",
      "args": ["-y", "@canvas4agents/mcp", "--project", "/path/to/your/project"]
    }
  }
}
```

Restart Claude Desktop, then ask for a page: the result shows the Studio's card in the chat. Open
it for the side panel. To try a local build, use `"command": "node"` and
`"args": ["/path/to/canvas4agents/packages/mcp/dist/cli.js", "--project", "/path/to/project"]`.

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
npx -y @canvas4agents/mcp install-skill --claude   # Claude Code: ~/.claude/skills/
npx -y @canvas4agents/mcp install-skill --codex    # Codex: ~/.agents/skills/
npx -y @canvas4agents/mcp install-skill --claude --project   # this project: .claude/skills/
npx -y @canvas4agents/mcp install-skill --dir <skills folder> # any other agent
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
See [One project per page](../studio/README.md#one-project-per-page).

## License

MIT
