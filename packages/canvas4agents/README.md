# canvas4agents

The sandboxed canvas where AI agents and humans edit HTML together: the core library of
[canvas4agents](https://github.com/joao-cabral/canvas4agents).

**[canvas4agents.dev](https://canvas4agents.dev)** · [GitHub](https://github.com/joao-cabral/canvas4agents) ·
[Live demo](https://canvas4agents.dev/demo/) · [Changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md)

**Status: alpha.** APIs may change before 1.0.

> **Want your agent to design on a canvas?** You don't need this package directly. Add the MCP
> server [`@canvas4agents/mcp`](https://www.npmjs.com/package/@canvas4agents/mcp) to your agent
> (Claude Code, Codex, Cursor, Claude Desktop…). This package is for developers who put the canvas
> in their own app or agent.

What is in it:

- **The core** (`canvas4agents`): the bridge, the protocol, the channel, history and resize
  helpers. Every artboard runs in an isolated, sandboxed iframe. No dependencies.
- **React components** (`canvas4agents/react`, React 19 as an optional peer): a canvas of
  artboards with pan, zoom, selection, an inspector, layers, comments and a pen.
- **The agent contract** (`canvas4agents/agent`): list, read, describe and apply with version
  checks, the same over a JS API, MCP and HTTP, in Node, browsers and Workers.
- **Export** (`canvas4agents/export`): PNG, SVG, PDF, HTML, and animations as GIF, WebP, MP4 or SVG, in the browser, no dependency.

Artboards out of view sleep as stills: 24 artboards zoomed out take 191 MB instead of 455 MB in
Chrome (−58%, [benchmark](https://github.com/joao-cabral/canvas4agents/blob/main/bench/README.md)).

```sh
npm install canvas4agents
```

The other packages:

| Package                                                                              | What it is for                                           |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| [`@canvas4agents/mcp`](https://www.npmjs.com/package/@canvas4agents/mcp)             | The MCP server people add to their agent.                |
| [`@canvas4agents/studio`](https://www.npmjs.com/package/@canvas4agents/studio)       | The Studio app and its local server, to embed in a host. |
| [`@canvas4agents/workspace`](https://www.npmjs.com/package/@canvas4agents/workspace) | A project's canvas files on disk (Node).                 |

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

## Connect an agent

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
returns an undo. An artboard with `basedOn` (the id of the design it is a proposal for) marks that
one as current, and the dialog then offers to delete it too (`onKeep`'s `replaceCurrent`); its
`caption` shows under its name, and `ArtboardCanvas`'s `onCaption` lets people edit it. `keepProposal` and `restoreProposals` do it on a list in memory;
`CanvasFile.keep(id)` and `restore(trash)` in `@canvas4agents/workspace` on disk.

Artboards with the same `screen` and a `platform` each (`ios`, `android`, `web`, `macos`,
`windows`, `linux`) are the versions of one screen: `ArtboardCanvas` frames them, draws each in its
device and compares them with what they recorded (`synced`, `matches`) to say which are behind.
`onScreenUpdate` asks your agent to bring them up to date, `onScreenSynced` records that they agree.

The tools themselves are portable: `createCanvasTools({ project, live })` in `canvas4agents/agent`
gives their names, descriptions, JSON schemas and handlers, to register in any agent host (an SDK's
tool list, a plugin). `toolProject(project)` from `@canvas4agents/workspace` and `storeProject(store)`
give them something to work on. Two hooks shape the design: a project with `designContext()` (on
disk: DESIGN.md and PRODUCT.md at its root, `findDesignContext`) points the agent to its brief and
adds `canvas_design_context`, and `designCheck(written)` runs a design linter of your choice on
the HTML just written, next to the small built-in check (below), and returns `DesignFinding`s (`file`, `artboard`,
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

The built-in check runs on every create and apply (`options: { builtInCheck: false }` turns it
off). It only warns, and says so when the brief may want it that way:

| Rule                  | What it finds                                                                     |
| --------------------- | --------------------------------------------------------------------------------- |
| `nested-radius`       | A box near a rounded corner whose radius is not the outer one minus the distance. |
| `emoji-icon`          | An emoji in place of an icon (not in a sentence or a reaction count).             |
| `colored-glow`        | A wide, saturated `box-shadow`.                                                   |
| `placeholder-content` | "John Doe", "Acme", lorem ipsum, `[Company Name]`.                                |
| `cliche-copy`         | Stock phrases such as "unlock the power of" or "potencialize".                    |

`nested-radius` needs the page laid out: an editor connected to the live session measures it in a
hidden frame (`LiveSource.corners`; `useAgentSession` has it). Without one, the other rules still
run. `checkHtml(html)` gives them on their own.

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

## Export

The Studio's Export menu (⇧⌘E) and the `canvas_export` tool save an artboard, one element of it,
or every artboard of a file as PNG, SVG, PDF, HTML, or GIF, WebP and MP4 when it is animated. `canvas4agents/export` does it in the browser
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

## License

MIT
