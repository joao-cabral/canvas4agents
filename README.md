# canvas4agents

The sandboxed canvas where AI agents and humans edit HTML together.

> **Looking for the app?** [opencode-canvas4agents](https://github.com/joao-cabral/opencode-canvas4agents)
> puts the Studio next to the chat in OpenCode Desktop: the agent designs pages and components on a
> canvas, you edit, comment and pick. This repository is its open-source foundation, for
> developers who want the canvas in their own app or agent. See [canvas4agents.dev](https://canvas4agents.dev/).

**Status: alpha.** The framework-free core (bridge, protocol, channel, history, resize helpers)
and the React components (`canvas4agents/react`) are here. So are the agent contract
(`canvas4agents/agent`) and an MCP server (`@canvas4agents/mcp`). APIs may change before 1.0.

- Edit AI-generated HTML safely: every artboard runs in an isolated, sandboxed iframe.
- Agents edit without wiping your hand edits: selector-based operations with version checks.
- Lightweight: artboards out of view sleep as stills. 24 artboards zoomed out take 191 MB instead
  of 455 MB in Chrome (−58%, [benchmark](bench/README.md)).
- Works with any agent: one contract over a JS API, MCP and HTTP.

**[canvas4agents.dev](https://canvas4agents.dev/)** · **[Try it in your browser →](https://canvas4agents.dev/demo/)**
A whole design project in the Studio: edit it by hand, paste your own HTML, or click
_Connect agent_ to let Claude Code, Codex or Cursor edit it live.

```sh
npm install canvas4agents
```

| Package                                          | What it is                                                                                   |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| [`canvas4agents`](packages/canvas4agents)        | Core, React components (`/react`) and the agent contract (`/agent`). No server dependencies. |
| [`@canvas4agents/workspace`](packages/workspace) | A project's canvas files on disk: artboards, comments, trash, index (Node).                  |
| [`@canvas4agents/studio`](packages/studio)       | The Studio app to see and edit a project with an agent, and its local server.                |
| [`@canvas4agents/mcp`](packages/mcp)             | MCP server and the `canvas4agents-mcp` bin (Node).                                           |

## Usage

```ts
import { ArtboardChannel, createArtboardSrcDoc, createHistory, pushHistory } from 'canvas4agents'

const iframe = document.querySelector('iframe')! // <iframe sandbox="allow-scripts">
const history = createHistory(html)
iframe.srcdoc = createArtboardSrcDoc(html, { origin: location.origin })

const channel = new ArtboardChannel(iframe, {
  onEvent: async (event) => {
    if (event.type !== 'dblclick') return
    const result = await channel.send({ type: 'editText', nodeId: event.nodeId })
    if (result.html) pushHistory(history, result.html) // clean HTML, one undo step
  },
})
```

Never add `allow-same-origin` to the iframe: the opaque origin is what keeps the page away from
your app.

## React

`canvas4agents/react` (React 19, optional peer) gives a canvas of artboards with pan, zoom and
sleeping stills, selection with a bubble, an inspector, layers, comments, a pen to sketch on an
artboard (P) and a preview mode. A sketch is saved in the artboard as an
`<svg data-component="sketch">`, so the agent reads it with its usual tools as instructions on what
lies under it; `useCanvasEditor({ drawing: false })` hides the pen.

```tsx
import {
  ArtboardCanvas,
  createCanvasCopy,
  useCanvasEditor,
  useLocalComments,
} from 'canvas4agents/react'
import 'canvas4agents/react/styles.css'

const copy = createCanvasCopy('en', { assistantName: 'Claude' })

function Editor({ artboards, save }) {
  const comments = useLocalComments({ authorName: 'You' })
  const editor = useCanvasEditor({ artboards, copy, comments, onChange: save })
  return <ArtboardCanvas editor={editor} canvasId="my-project" />
}
```

Put `<Inspector editor={editor} layers={<LayersPanel … />} />` in a `<SidePanel>` next to it, and
wrap everything in `<CanvasHostProvider>` to plug your media library, link picker and fonts.

Your own controls plug in without touching the canvas's markup:

```tsx
const editor = useCanvasEditor({
  artboards,
  copy,
  // Runs for keys on the canvas and inside artboards, before V, H, C and zoom.
  keyHandlers: [(key) => key.key === 'i' && (openInsertPanel(), true)],
  // `toolbar: false` keeps a kind insertable (editor.toggleInsert) without a toolbar button.
  insertables: [...DEFAULT_INSERTABLES, { kind: 'pricing', html: () => pricingHtml, toolbar: false }],
  bridge: { maxInsertHtml: 16_000 }, // one inserted element; default 4000 characters
})

<ArtboardCanvas
  editor={editor}
  toolbarHistory="none" // draw undo/redo yourself with editor.stepFromBar
  renderBubbleActions={(selection) => (
    <button className="c4a-bubble-button" onClick={() => sendToChat(selection)} type="button">
      Chat
    </button>
  )}
  onHandleHover={(hovering) => requestRedraw()} // only hosts that must ask to redraw
/>
```

A host whose chat starts a turn with each message can ask what to do first: `prompt` opens a
field next to the element (or the artboard) that sends only a typed text, Enter to send, Escape
to give up:

```tsx
;<ArtboardCanvas
  editor={editor}
  prompt={{
    artboardId,
    node: selection.node,
    placeholder: 'Ask the agent about this…',
    onSubmit,
    onCancel,
  }}
/>
```

The camera is on the editor, and the canvas has a page mode and a dotted background:

```tsx
;<ArtboardCanvas editor={editor} page={pageId} background="dots" />

editor.camera.animateTo(editor.camera.artboardRect('home')!, { duration: 300 })
editor.camera.zoomAt(1.25, { clientX, clientY })
const stop = editor.camera.subscribe(({ x, y, zoom }) => moveOverlay(x, y, zoom))
```

Tooltips and the color picker are on by default and set on the provider:

```tsx
<CanvasHostProvider
  colorPicker="inline" // or "native" for the browser's picker
  systemColorPicker={false} // hide "More" where the native picker does not open
  onTooltipChange={() => requestRedraw()}
>
```

Call `installTooltips(document)` once to give your own buttons the same tooltips (and pass
`tooltips={false}` so the canvas's do not show twice).

An Insert panel with 45 wireframe components (and your project's own) is a separate entry:

```tsx
import { InsertButton, InsertPanel, LIBRARY_INSERTABLES, useInsertPanel } from 'canvas4agents/react/library'

const insert = useInsertPanel()
const editor = useCanvasEditor({ artboards, copy, insertables: LIBRARY_INSERTABLES, keyHandlers: [insert.keyHandler] })

<div style={{ position: 'relative' }}>
  <ArtboardCanvas editor={editor} toolbarExtras={<InsertButton editor={editor} state={insert} />} />
  <InsertPanel editor={editor} state={insert} />
</div>
```

The icons (`PlusIcon`, `CloseIcon`…) and the menu parts (`Popover`, `MenuItem`, `MenuSeparator`,
`MenuLabel`) are exported, so host menus match the canvas.

## Agents (MCP)

`@canvas4agents/mcp` lets any MCP client (Claude Code, Codex, Cursor…) edit HTML documents with
selector-based operations and version checks, so the agent changes only what it was asked and
never wipes an edit made by hand.

```sh
# Artboards open in the browser editor (the online demo or examples/studio with ?live=1, or your app with useAgentSession)
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --live

# A project's canvas files on disk (.canvas4agents/ in the current folder), shown live when the editor is open
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --project --live

# The same, with the Studio app on this machine: the browser opens on it when the agent first
# creates artboards, and the tools give the agent its address (--no-open to never open it)
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --studio

# Or the .html files in a folder
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --dir ./pages
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.canvas4agents]
command = "npx"
args = ["-y", "@canvas4agents/mcp", "--live"]
```

Cursor (`.cursor/mcp.json`) and other clients with a JSON config:

```json
{
  "mcpServers": {
    "canvas4agents": { "command": "npx", "args": ["-y", "@canvas4agents/mcp", "--live"] }
  }
}
```

Tools: `canvas_list`, `canvas_read`, `canvas_describe` (a short outline with element ids),
`canvas_apply` (needs `baseVersion`; all or nothing), `canvas_create` (new artboards, 2 to 4
variations with a `group`), `canvas_comments`, `canvas_reply_comment`, `canvas_components`,
`canvas_capture` (it needs the live editor open, and says where to open it otherwise); with
`--project`, `canvas_design_context` (the
project's DESIGN.md and PRODUCT.md, summarized), and with a folder (`--project`, `--studio`,
`--dir`) `canvas_export` (files in the project folder, see [Export](#export)). With `--project` or
`--studio`, `canvas_arrange` lays the artboards out (see [Layout](#layout)). Then ask: _"Change the coffee shop headline to 'Fresh every
morning'"_. The agent describes the artboard, sends
`{ op: 'setText', nodeId: '1.0.0', content: 'Fresh every morning' }` with the version it read, and
the artboard changes in the browser as one undo step. If you edited it in the meantime, the write
is refused with a `conflict` and the agent reads it again.

The [online demo](https://canvas4agents.dev/demo/) is the Studio on a project kept in the page
(`examples/studio`), and connects too: **Connect agent** asks which
client you use (Claude Code, Claude Desktop, OpenCode, Codex, Cursor, VS Code, Antigravity, Gemini
CLI, Windsurf, ChatGPT or any other) and shows its exact setup, with
`--allow-origin https://canvas4agents.dev`, because only `localhost` pages may connect by
default. Your browser may ask once to allow the page to reach your local network.

In your own app, connect the editor with one hook:

```tsx
import { useAgentSession } from 'canvas4agents/react'

const agent = useAgentSession({ editor, comments }) // agent.status: 'connecting' | 'connected' …
```

Several tabs can stay connected at once: the agent's requests go to the tab used last, and a
write reaches every tab that has the artboard at the same version. If your app groups artboards
in collections (canvas files, page sets) and shows one at a time, pass the one it shows with
`useAgentSession({ editor, collection: 'landing' })`: the agent then sees its artboards as
`landing:<id>`. Collections are also a store interface (`CollectionStore`, with
`qualifyId`, `splitId` and `createMemoryCollections` in `canvas4agents/agent`).

An app with several projects (folders whose files may share a slug, such as every project's
"main") also passes the one it shows: `useAgentSession({ editor, collection: 'main', project:
key })`. The live protocol (`canvas4agents-live/2`) carries it as an optional `project` on the
documents, the comments, `hello` and `documents` (the project of `shown`), and back on `write`
and `capture`; one hub then serves them all, and `hub.forProject(key)` (or the tools, given a
`ToolProject` with a `key`, such as `toolProject(project)`) only takes what an editor shows of
that project. Editors and servers without it match collections by slug, as before.

To show what the agent is doing (its cursor on the element a tool works on, a status pill with
Stop while its turn runs, placeholders for the artboards it is still writing), put the presence
layer next to the canvas:

```tsx
import { AgentPresenceLayer, ArtboardCanvas, useActivityStream } from 'canvas4agents/react'

;<div style={{ position: 'relative' }}>
  <ArtboardCanvas editor={editor} />
  <AgentPresenceLayer activity={agent.activity} editor={editor} />
</div>
```

`agent.activity` comes over the live session; a server of your own can stream it as server-sent
events instead (`serveActivity` in `@canvas4agents/workspace`, read with
`useActivityStream(url)`), and feed it from `ActivityHub` and `DraftTracker` in
`canvas4agents/agent`.

When an agent makes variations together (`canvas_create` with a `group`), give your artboards
their `group` and let people keep one: `useKeepProposal({ editor, artboards, onKeep })` asks
first (`KeepProposalDialog`), `KeepProposalButton` goes in `renderArtboardActions`, and `onKeep`
returns an undo. `keepProposal` and `restoreProposals` do it on a list in memory;
`CanvasFile.keep(id)` and `restore(trash)` in `@canvas4agents/workspace` on disk.

The tools themselves are portable: `createCanvasTools({ project, live })` in `canvas4agents/agent`
gives their names, descriptions, JSON schemas and handlers, to register in any agent host (an SDK's
tool list, a plugin). `toolProject(project)` from `@canvas4agents/workspace` and `storeProject(store)`
give them something to work on. Two hooks shape the design: a project with `designContext()` (on
disk: DESIGN.md and PRODUCT.md at its root, `findDesignContext`) points the agent to its brief and
adds `canvas_design_context`, and `designCheck(written)` runs a design linter of your choice on
the HTML just written (canvas4agents ships none) and returns `DesignFinding`s (`file`, `artboard`,
`rule`, `severity`, `message`, and the element as `nodeId`, a `selector` or a `line`, with a
`column`, a `snippet` and a `tag` when the linter has them). The tools place each finding on its
element (by the snippet in the source, a class it names — `.card-body`, `class="…"`, a quoted or
bare class of the page —, the text it quotes, its tag; `approximate` when several remain and
nothing told them apart; a finding with no line that nothing places gets `scope: 'artboard'`
and reads "whole artboard"), make its message plain, list them in the create and apply
results grouped by rule (at most 8 rules per artboard; never failing the call) and keep every
finding, up to 100 per artboard, in a `DesignFindings` store; give the same store to the Studio
(`designFindings`) and it shows them on the artboards. `check(written)`, the plain-text form, still
adds its lines. `canvas4agents/agent/findings` has the type, the grouping (`findingGroupLines`,
`findingLines`) and the store without the HTML parser, for a page to import.

### Layout

A canvas file shows its artboards in rows, top to bottom, with columns that line up across rows;
in a column each artboard sits right under the one above it (rows order the artboards, they are
not bands), so an artboard can sit right below another one, even next to a taller page. Rows are
layout only: `group` still marks the proposals "Keep this" compares. `canvas_arrange` moves
artboards and rows without touching their HTML, with a version check like `canvas_apply`
(`baseVersion` is the `layoutVersion` from `canvas_describe` without an `id`, which answers the
layout as text, or from `canvas_list`). For _"put A2 below A"_:

```json
{
  "baseVersion": "0f3a9c2e81b4d7",
  "moves": [{ "op": "move", "artboards": ["main:a2"], "below": "main:a" }]
}
```

`move` places `artboards` `below` an artboard (the row under its row, in its column; a new row
right under it when that place is taken), `before` or `after` one, or into a `row` (a name or
number; a new name makes a row at the bottom) at `column`; `moveRow` moves a row `before` or
`after` another, or `to` a number; `renameRow` names one. All moves or none; the result shows the
new layout, and `conflict` the current one when someone changed it meanwhile. `canvas_create` takes
the same `below`, `before`, `after`, `row` and `column`, so new proposals go where they belong at
once. In the manifest, an artboard's `row` names its row (none: the unnamed row; a manifest
without rows is one row, as before) and `column` anchors it to a column; `arrange`,
`layoutRows` and `layoutVersion` in `canvas4agents/agent` do the same on any list, and a host's
own `ToolProject` gets the tool with `canArrange` and `ToolFile.arrange`. The canvas
(`ArtboardCanvas`) shows `CanvasArtboard.row` and `column` the same way.

People arrange by hand too: with `onArrange(moves, artboardId)`, `ArtboardCanvas` drags an
artboard by its name (past 4 px, so a click still selects), shows where it lands (a bar before or
after an artboard, or right under or over one in its column; Escape cancels) and hands over
the same `moves` `canvas_arrange` takes; without it nothing drags. The Studio saves them like the
tool, at the `layoutVersion` it shows (a conflict reloads the layout and says so), tells the
agent's context the layout changed, and undoes the last move with ⌘Z while it is the latest
thing done (`restoreMoves(current, previous)` in `canvas4agents/agent` gives the moves back).

`canvas_list` answers, besides the files, `defaultFile`, and with live editors `editor` (`open on
the file "…"`, `open on another project` or `closed`) and `editorUrl` when the host gives
`editorUrl(file)`, the address the agent shares with the user. When that address is the host's own
panel, which the user cannot open by a link, set `options.editorLink: 'none'`: no text mentions a
link then. `canvas_reply_comment` replies through the live editor when it shows the
comment's file, else in the file's saved comments (`ToolFile.replyComment`, on disk with
`toolProject`).

The same contract works without MCP, in Node, browsers and Workers:

```ts
import { apply, createMemoryStore, describe, read } from 'canvas4agents/agent'

const store = createMemoryStore([{ id: 'home', html }]) // or your own DocumentStore
const doc = await read(store, 'home')
if (!doc.ok) throw new Error(doc.message)
console.log(describe(doc.html).text) // [1.0.0] h1 "Small batch coffee"
await apply(store, 'home', [{ op: 'setText', selector: 'h1', content: 'New' }], {
  baseVersion: doc.version,
})
// → { status: 'ok', version } | { status: 'conflict', currentVersion, editedBy } | { status: 'error', … }
```

It also has what a host needs around the agent:

- `elementAt(html, nodeId)` and `contextNote(item)`: the HTML and selector of a selected element,
  and the note that tells the agent what the user points at (an element, artboard, component,
  comment or kept proposal) with the tool to use next.
- `extractComponents`, `readComponents` and `reuseWarnings`: the project's components marked with
  `data-component="Name"`, and a warning when new HTML looks like one without reusing it.
- `PartialJsonReader` and `draftInput`: read a create tool's input while it streams, to show the
  artboards before the call ends.
- `AgentEvent`, `Draft`, `editLabel`, `callLabel`: what an agent is doing, in a few words.
- `toLiveComments(saved)`: comments as an editor saved them, in the shape an agent reads.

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

## Workspace

`@canvas4agents/workspace` keeps a project's canvas on disk, in `.canvas4agents/` by default:
canvas files ("Main", "Landing", "Components"…) with their artboards as HTML files, names, groups
and widths, and the comments. A project is a `CollectionStore` and each file a `DocumentStore`, so
the agent contract works on them directly.

```ts
import { openProject, projectIndex } from '@canvas4agents/workspace'

const project = await openProject(process.cwd()) // or { folder: 'design' }
const landing = await project.createFile('Landing')
await landing.create(
  [
    { name: 'A', html },
    { name: 'B', html },
  ],
  'Hero',
) // two proposals
const kept = await landing.keep('hero-a') // removes B, keeps it in .trash/
if (kept.ok) await landing.restore(kept.trash) // Undo, also after a restart
const store = await project.collection('landing') // read / apply from canvas4agents/agent
const index = await projectIndex(project) // files, artboards and components for a picker
```

## Studio

`@canvas4agents/studio` is a whole editor on top of the rest: the project's canvas files, their
artboards with version-checked saves, comments, "Keep this", the components in the Insert panel,
a page view, and the agent's cursor and drafts. `canvas4agents-mcp --studio` serves it; your own
server or page can too:

```ts
import { startStudioServer } from '@canvas4agents/studio/server'
import { Workspace } from '@canvas4agents/workspace'

const workspace = new Workspace()
workspace.open(process.cwd())
const studio = await startStudioServer({ workspace }) // studio.url: http://127.0.0.1:<port>/
```

```tsx
import { memoryStudioApi, mountStudio } from '@canvas4agents/studio' // or httpStudioApi()
import 'canvas4agents/react/styles.css'
import '@canvas4agents/studio/styles.css'

mountStudio(element, { api: memoryStudioApi({ projects: [{ name: 'Demo', files }] }) })
```

An app that embeds it (an agent's window, an IDE panel) passes a `host` adapter: the Studio sends
it what the person picks (an element, an artboard, a kept proposal) as notes for the agent, and a
`design` message from each artboard's Design menu (a design pass such as "polish") and from the
findings badge ("Ask the agent to fix them"). The badge shows the design-check findings the state
gives (`StudioProject.findings`); a finding selects its element.

Over HTTP the Studio server answers `GET /api/state?project=<key>&file=<slug>` with `{ hubPort,
hubError, projects }` (each project with its files, the shown file's artboards and `findings`),
and the rest under `/api/canvases/<project or file key>/…`. Its live session reports the project
it shows, so one live hub can serve every project of the workspace. A host whose page belongs to
one folder passes `lockProject` to the Studio (no project switcher; the state asked with
`&scope=project`) and `allowedProjects` to the server, which refuses the other projects on every
route, and to `startLiveHub`, which binds each WebSocket connection to the projects of the URL it
opened (a panel token in the path, given to the Studio as `liveUrl`) and closes one that names
another (see the [Studio's README](packages/studio/README.md#one-project-per-page)).

## Export

The Studio's Export menu (⇧⌘E) and the `canvas_export` tool save an artboard, one element of it,
or every artboard of a file as PNG, SVG, PDF or HTML. `canvas4agents/export` does it in the browser
with no dependency, and its writers (PNG, PDF, ZIP), the CSS rewriting and the element page run
anywhere:

```ts
import { exportArtboards } from 'canvas4agents/export'
import { exportEditorArtboards } from 'canvas4agents/react' // the same, from a canvas editor

const file = await exportArtboards([{ name: 'Home', html, width: 1280 }], {
  format: 'png',
  scale: 2,
  name: 'Main',
})
// file: { name: 'home@2x.png', data: Uint8Array, mimeType: 'image/png', width, height, missing? }
```

Each page is loaded in a hidden artboard iframe (same sandbox and CSP as the canvas) at the
artboard's width, so an export never wakes or moves the canvas. Its bridge copies the page (no
scripts, current images, form values, canvases as images); the host inlines what the sandbox
cannot fetch (style sheets it could not read, web fonts of the characters shown, images) as data
URLs, and decides media queries and `vh`/`vw` for the artboard's screen.

- **PNG** (1x or 2x, default 2x): that SVG drawn band by band and encoded as it goes, so a tall page
  at 2x never needs a canvas of its size. An element is cropped to its box (a shadow outside the
  box is cut); with `transparent`, it is drawn alone, without the page behind it.
- **SVG**: the page inside a `<foreignObject>`, fonts and images inlined. Browsers show it as the
  page; it is not vector shapes, and Figma or Illustrator import it only partly.
- **PDF**: pages as PNG images (2x), one per artboard, sized in points (1 px = 0.75 pt); a page
  taller than 19,200 px (200 in, the largest Acrobat opens) is cut into equal pages. Text is not
  selectable. Images work the same in the Studio and for the agent with no print dialog, from a
  small writer of our own (an RGB PNG goes in as it is, with the PNG predictor).
- **HTML**: the artboard's HTML as saved. An element gives a page with the artboard's `<head>`
  (styles, fonts, links) and the element inside its ancestors as `display: contents` wrappers, so
  selectors such as `.card p` still match; the ancestors' own boxes (a background, a grid) are
  lost, and the artboard's scripts are not kept.
- Several artboards: a ZIP (stored, no compression; PNG and PDF are compressed already), or for
  PDF one file with a page per artboard.

Limits: images and fonts on servers without CORS (`Access-Control-Allow-Origin`) cannot be
inlined and are missing from PNG, SVG and PDF (the result lists them); iframes and videos without
a poster become grey boxes; pages are cut at 20,000 px tall; PNG is at most 16,384 px wide (the
scale shrinks to fit). The agent's PNG, SVG and PDF are drawn by the open editor (it must be
connected, as for `canvas_capture`); its HTML exports need no editor. An editor answers the live
protocol's optional `export` request when it says `capabilities.export` (`useAgentSession` does).

Files are never written over another: a name taken in the folder gets `-2`, `-3`… before the
extension (`home@2x-2.png`), for `canvas_export` (unless `overwrite: true`), the Studio and a
host that uses the same helpers: `numberedName` and `exportFileName` in `canvas4agents/export`,
and in `@canvas4agents/workspace` `writeProjectFile(directory, path, data, { overwrite })`,
`saveExport(directory, name, data)` (into `.canvas4agents/exports/`), `uniqueExportPath(folder,
name)` (the new file opened with `wx`, the next number on a clash, so two writers never share
one), `listExports(directory)` and `exportFileOf(directory, path)`.

## Example

```sh
npm install
npm run dev # opens examples/basic
npm run dev:react # opens examples/react: the canvas in your own app (add ?live=1 to connect an agent)
npm run dev:studio # opens examples/studio, the online demo (add ?live=1 to connect an agent)
npm run build && node examples/agent-client/client.mjs edit --live # a test MCP client
npm run check # typecheck, lint, tests and build, as in CI
```

## License

MIT
