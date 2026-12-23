# @canvas4agents/studio

The Studio of [canvas4agents](https://github.com/joao-cabral/canvas4agents): the canvas app where
people see and edit what an agent designs, and the local server that serves it. For hosts that
embed it: an app, an IDE panel, a plugin, a chat.

**[canvas4agents.dev](https://canvas4agents.dev)** · [GitHub](https://github.com/joao-cabral/canvas4agents) ·
[Live demo](https://canvas4agents.dev/demo/) · [Changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md)

![The user rewrites the headline by hand in the Studio. The agent sees the artboard was edited by a human and changes only the button.](https://raw.githubusercontent.com/joao-cabral/canvas4agents/main/docs/media/hand-edit.gif)

**Status: alpha.** APIs may change before 1.0.

> **Just want to use it?** Add the MCP server to your agent:
> `claude mcp add canvas4agents -- npx -y @canvas4agents/mcp@latest --studio`. It serves this Studio for
> you. See [`@canvas4agents/mcp`](https://www.npmjs.com/package/@canvas4agents/mcp).

```sh
npm install @canvas4agents/studio @canvas4agents/workspace canvas4agents
```

It has two sides:

- **The app** (`@canvas4agents/studio`, browser): `mountStudio(element, options)` or the React
  component `StudioApp`. It shows a project's canvas files, their artboards, comments, "Keep this",
  the Insert panel, a page view, Export, and the agent's cursor and drafts.
- **The server** (`@canvas4agents/studio/server`, Node): `startStudioServer`,
  `createStudioHandler` for your own server, or `createStudioBackend` without HTTP.

## Quick start

```ts
// Node: serve the Studio for the current folder.
import { startStudioServer } from '@canvas4agents/studio/server'
import { Workspace } from '@canvas4agents/workspace'

const workspace = new Workspace()
workspace.open(process.cwd())
const studio = await startStudioServer({ workspace }) // studio.url: http://127.0.0.1:<port>/
```

```tsx
// Browser: mount the app in your own page.
import { httpStudioApi, mountStudio } from '@canvas4agents/studio'
import 'canvas4agents/react/styles.css'
import '@canvas4agents/studio/styles.css'

mountStudio(document.getElementById('studio')!, { api: httpStudioApi() })
```

For the dark theme, put the class `c4a-dark` on `<html>`.

### `mountStudio` options

They are the props of `StudioApp`, plus `pageZoom`.

| Option                                                  | What it does                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api`                                                   | The backend: `httpStudioApi()` (the Studio server), `memoryStudioApi(...)` (in the page), `mcpStudioApi(app)` (an MCP App) or your own `StudioApi`. Required. |
| `host`                                                  | A `StudioHostAdapter`: gets what the person picks (an element, an artboard, a comment, a kept proposal) as notes for your agent.                              |
| `project`, `file`, `artboard`                           | What to show first. Default: the address's `canvas` and `file`, else the first project.                                                                       |
| `lockProject`                                           | Keeps the Studio on one project: no project switcher, and the state is asked for that project only. Pair it with the server's `allowedProjects`.              |
| `liveUrl`                                               | The live hub's WebSocket URL, or a function of the `hubPort` the state reports. Default `ws://127.0.0.1:<hubPort>`.                                           |
| `pageZoom`                                              | Makes the page a [page zoom shell](#page-zoom-shell-hosts-that-zoom-the-whole-page), for hosts that zoom the whole page on Cmd/Ctrl + = / −.                  |
| `locale`, `agentName`                                   | The canvas's language (default `en`) and the agent's name on it (default "Agent").                                                                            |
| `syncAddress`                                           | Keeps the address in sync with the file shown. `false` where the address is not the Studio's.                                                                 |
| `stills`                                                | Stills of the artboards off screen. Default `true`.                                                                                                           |
| `renderArtboardActions`, `designCommands`, `canvasHost` | Your own artboard actions, Design menu commands, media library, link picker and fonts.                                                                        |
| `onViewChange`                                          | The file, artboard and agent status as they change.                                                                                                           |

### Server options

`startStudioServer`, `createStudioHandler` and `createStudioBackend` take:

| Option                          | What it does                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `workspace`                     | The projects to serve (`Workspace` from `@canvas4agents/workspace`). Required.                          |
| `port`, `host`                  | Where `startStudioServer` listens. Default: a free port on `127.0.0.1`.                                 |
| `hubPort`, `activity`, `drafts` | The live hub's port and the agent's activity, from `@canvas4agents/mcp`.                                |
| `onMessage`                     | Notes from the page, sent with a host adapter.                                                          |
| `allowedProjects(request, url)` | The project keys a request may reach: [one project per page](#one-project-per-page).                    |
| `allowedOrigins`                | Other page origins allowed to change things (a host that proxies the routes).                           |
| `routes`                        | Your own routes, before the Studio's.                                                                   |
| `designFindings`                | A `DesignFindings` store: the Studio shows the design check's findings.                                 |
| `saveDialog`, `openExports`     | The system's save dialog for Save as…, and Open / Reveal for exports. Only on the person's own machine. |
| `review`                        | Share, from `createReviewLinks({ url })`. Off without it. Only on the person's own machine.             |
| `moveCanvas`                    | `false`: the Studio only says where the canvas is saved. For a server not on the person's machine.      |
| `onError`                       | Errors of a request (it answers `500`).                                                                 |

## Server (Node)

```ts
import { startStudioServer } from '@canvas4agents/studio/server'
import { Workspace } from '@canvas4agents/workspace'

const workspace = new Workspace()
workspace.open(process.cwd())
const studio = await startStudioServer({
  workspace,
  hubPort: () => live.port, // a live hub from @canvas4agents/mcp, for the agent session
  activity: live.activity, // the agent's cursor and drafts
  onMessage: (message) => toMyAgent(message), // notes from the page, with a host adapter
})
```

It listens on `127.0.0.1`, refuses requests that name another host and writes from other sites,
and serves artboards as plain text. `routes` adds your own routes; `setOptions` swaps the options
without closing the port; `createStudioHandler` gives the request listener for your own server.

The rules of its routes (the handler applies them; a host's `routes` get the first two):

- **Host**: a request naming another host than the server's `origin` is refused (`421`).
- **Origin on every change**: `POST`, `PUT`, `PATCH` and `DELETE` (saving an export, Save as…
  and Open / Reveal included) need an `Origin` header equal to the server's own origin (`origin`, else
  `http://<Host>`) or one of `allowedOrigins`; without one, or with another, `403`. Browsers send
  `Origin` with all of them, so the Studio page passes and a page of another site, which can post
  to `127.0.0.1` too, does not. A program on the machine sends the Studio's origin itself.
- **Types a form cannot send**: JSON bodies need `content-type: application/json`, and an export's
  bytes a type of their own (`image/png`, `application/octet-stream`…), not `text/plain`, a form's
  type or none (`415`).
- **Answers, never a hang**: bad JSON or a wrong shape `400`, another origin or a path out of the
  project (an export folder that is a link to elsewhere) `403`, `404`, too large `413`, anything
  else `500` with a short message (`onError` gets the error). The returned promise never rejects.

A host whose page is served from its own address and reaches these routes through its own server
(a proxy that keeps `Origin`) passes that address in `allowedOrigins`. A host that serves the
Studio page from this server, in a frame or a window, passes nothing.

### One project per page

By default the page sees every project of the workspace: `GET /api/state` lists them all, and the
Studio has a project switcher. A host whose page belongs to one folder (a panel of an agent's
session) keeps it there in two places:

- **The server** (the limit): `allowedProjects(request, url)` answers the project keys this
  request may reach, or `undefined` for all. `GET /api/state` then lists only them (`?project=`
  of another is `403`), and every route of a project or file key answers `403` for a key out of
  them: files, open, components, artboards, keep, restore, comments, the activity stream and stop,
  and the exports with Open and Reveal; `POST /api/message` too, for a message naming another
  project. An unknown key gets the same `403`, so a page cannot probe for projects. The host's
  own `routes` and the static app are not limited. The live hub is a separate server: limit it
  with its own `allowedProjects` (below).
- **The page**: `StudioApp`'s `lockProject` (below) asks the state for its project only
  (`GET /api/state?project=<key>&scope=project`, which any server answers with that project
  alone) and never switches project. `scope=project` is the page's request, not a limit: rely on
  `allowedProjects`.

```ts
createStudioHandler({
  workspace,
  // The panel's project, from what the host knows of this page (its address, a cookie, a token).
  allowedProjects: (request, url) => panelProjects(request, url),
})
```

#### The live hub, per panel

The Studio's live session (the agent's reads, writes, captures and activity) goes over the live
hub's WebSocket, which by default takes any local page and any project key it names.
`startLiveHub` (`@canvas4agents/mcp`) takes the same `allowedProjects(request, url)`, called once
at the WebSocket upgrade with the upgrade's HTTP request and URL. The hub accepts any path, so the
host gives each panel a URL that names it, such as `ws://127.0.0.1:<port>/<panel token>/live` or
`?token=`, passes it to the Studio as `liveUrl`, and maps the token to the panel's project:

```ts
const live = await startLiveHub({
  allowedProjects: (request, url) => {
    const panel = panels.get(url.pathname.split('/')[1] ?? '') // the host's token → project
    return panel ? [panel.projectKey] : [] // [] for an unknown token; undefined = every project
  },
})

mountStudio(element, {
  api: httpStudioApi(),
  project: panel.projectKey,
  lockProject: true,
  liveUrl: `ws://127.0.0.1:${live.port}/${panel.token}/live`,
})
```

When the page does not know the hub's port (it only reaches the Studio server), `liveUrl` can be a
function of the `hubPort` the state reports, so the port need not be in the page's address:

```ts
mountStudio(element, {
  api: httpStudioApi(),
  project: panel.projectKey,
  lockProject: true,
  liveUrl: (hubPort) => (hubPort ? `ws://127.0.0.1:${hubPort}/${panel.token}/live` : undefined),
})
```

The connection is then bound to those keys:

- A `hello` or `documents` message must name one of them as its `project`, and every document
  and comment it sends must be of them. Another project, an unknown key and no project at all are
  refused alike: an `error` message `{ code: 'project', message: 'This connection may not reach
  that project.' }`, then the connection closes with code `4003` (`LIVE_CLOSE_PROJECT`), and the
  editor stops retrying (`useAgentSession` reports the message). An empty list closes the
  connection at once the same way. A throw in `allowedProjects` refuses the upgrade (`403`).
- The hub never sends a list of projects, and the agent's requests go only to editors that hold
  the document in the agent's project. A bound connection gets the agent's activity (tool
  events, turn status, drafts) of its projects only, also when it opens in the middle of a turn.
- Origins are checked first, at the upgrade: by default only `localhost`, `127.0.0.1` and
  `[::1]` pages (and programs, which send no `Origin`) connect; with `allowedOrigins` only those
  origins (and no program without an `Origin`). Another origin gets `403` and no connection.

Without `allowedProjects` nothing changes (`mcp --studio`, `--live` and the MCP App).

### Without HTTP

`createStudioBackend({ workspace, … })` does what the routes do, with no request or response:
one method per op (`state`, `createFile`, `saveArtboard`, `keepProposal`, `comments`,
`saveExport`, `saveExportAs`, `activity`, `stop`…, listed in `STUDIO_OPS`), each taking an object of arguments
and resolving to the values of `StudioApi`, and `run(op, args)` to call one by name with
arguments from anywhere (another transport, such as a tool). An op refuses with a `StudioError`
whose `code` is `bad_input`, `forbidden`, `not_found`, `conflict` or `too_large` (the routes
answer `400`, `403`, `404`, `409` and `413`, `STUDIO_ERROR_STATUS`). `createStudioHandler` is
the HTTP layer over it: the host, origin and content-type rules above stay there.

```ts
import { createStudioBackend } from '@canvas4agents/studio/server'

const backend = createStudioBackend({ workspace })
const saved = await backend.run('saveArtboard', { file, id: 'home', html, baseVersion })
// { status: 'ok', version } | { status: 'conflict', version, html } | { status: 'gone' }
```

## App (browser)

```tsx
import { httpStudioApi, memoryStudioApi, mountStudio } from '@canvas4agents/studio'
import 'canvas4agents/react/styles.css'
import '@canvas4agents/studio/styles.css'

mountStudio(element, { api: httpStudioApi() }) // on the Studio server
mountStudio(element, {
  api: memoryStudioApi({
    projects: [
      { name: 'Demo', files: [{ name: 'Main', artboards: [{ id: 'home', name: 'Home', html }] }] },
    ],
  }),
})
```

`StudioApp` is the same as a React component. A backend of your own implements `StudioApi`. An
app that embeds the Studio passes `host` (`StudioHostAdapter`): it gets `selection`, `element`,
`artboard`, `comment`, `choice` and `move` (an artboard dragged to a new place, with `place`)
messages with a note for its agent, and can send `canvas` (show a project or file) and
`submitted`. With `StudioApi.arrange` (`POST /api/canvases/<file>/arrange`, the `arrange` op:
`{ moves, baseVersion }` → `{ status, version, artboards }`, the backend of `canvas_arrange`),
artboards are dragged by their name to arrange them; ⌘Z undoes the last move while no edit came
after it. A host whose chat starts a turn with each note (it cannot add the note to the person's
own message) sets `askInstruction`: Chat then asks for the instruction in a field on the canvas
(`instructionPlaceholder`) and the note carries it as `instruction`.

`lockProject` keeps the Studio on one project: `project`, else the address's `canvas` when it
opens, else the first the state lists. It has no project switcher, ignores a `canvas` message for
another project and later changes of the address, and asks the state for that project only
(`StudioApi.state(project, file, { only: true })`; `httpStudioApi` sends `&scope=project`), so the
page never gets the other projects' names or folders. Its files still switch. Pair it with the
server's `allowedProjects` (above). The MCP App View is locked on the server's project.

```tsx
mountStudio(element, { api: httpStudioApi(), host, project: sessionProjectKey, lockProject: true })
```

**Where the canvas is saved.** The menu of the canvas files says it (`StudioProject.place`) and opens
a panel that moves it between the project's folder and the person's own on this computer, after
asking (`StudioApi.moveCanvas`, `POST /api/canvases/<project>/place` with `{ to }`, the `moveCanvas`
op). The keys of the project and its files stay the same. A backend that gives no `place` has no
such row.

### In an MCP App

`@canvas4agents/mcp` serves the Studio as an MCP App View (`STUDIO_MCP_APP_HTML` in
`@canvas4agents/studio/server`: one HTML file, scripts and styles inline). Its entry runs the same
`StudioApp` on an ext-apps `App`:

```tsx
import { App } from '@modelcontextprotocol/ext-apps'
import { mcpHostAdapter, mcpStudioApi, StudioApp } from '@canvas4agents/studio'

const app = new App({ name: 'canvas4agents Studio', version })
await app.connect()
<StudioApp
  api={mcpStudioApi(app)} // each method calls the server's app tool canvas_studio
  host={mcpHostAdapter(app, { hostName: app.getHostVersion()?.name })}
  syncAddress={false} // the sandbox's address is not the Studio's
  stills={blobImagesShow} // false where the host’s policy blocks blob: images
/>
```

- `mcpStudioApi(app)` calls `canvas_studio` (`{ op, ...args }`) for each method. A refusal
  rejects with `McpStudioError` (`code` and the server's text); `activity` reads the agent's
  activity every second (`activityInterval`; the server keeps events for 5 s); `saveExport` and
  `saveExportAs` send base64.
- `mcpHostAdapter(app)` feature-detects what the host offers (`getHostCapabilities()`), never its
  name: notes the person sends (`comment`, `element`, `artboard`, `design`) → `ui/message`, batched
  into one message; with `ui/message` it sets `askInstruction`, so Chat on an element or artboard
  first asks what to do in a field on the canvas and the message starts with that text (never the
  bare selection: an `element` or `artboard` note without `instruction` is refused); the
  selection, the comments left in the Studio (`comments` message) and kept proposals →
  `ui/update-model-context`, one block that replaces the last and starts by saying it is context,
  not a request; `hostName` (the `hostInfo.name` of the handshake, if any; else "the chat") only
  names the host in the status texts and the field's placeholder; exports →
  `ui/download-file` (the host's own save dialog). A host without it gets the server's dialog
  through `saveExportAs`. Without `message`, notes go to the context and `post` answers the status
  text; without either, `chat` is `false` and the Studio hides its chat actions.
- The View keeps nothing in `localStorage`, `sessionStorage` or IndexedDB (they throw in the
  hosts' sandboxes), except the page zoom shell's base where storage works (below). The Export
  format and destination are remembered in memory.
- The View's height follows `containerDimensions` (`viewLayout`): a fixed `height` exactly; a
  `maxHeight` up to it, or the frame when taller (5000 and other huge values are no limit); in full
  screen without one, the frame (`100vh`); inline without one (a host panel with no dimensions,
  a host without full screen), 640 px or the frame when taller. Inline in a host with full screen
  it is the card. The size it reports is never smaller than its frame.
- The Studio fits a narrow panel (a chat's side panel, down to about 200 px): below 600 px
  Preview, Settings, Export and the agent's status move into a "⋯" menu; below 480 px the top is
  one pill, the switchers and "⋯", which also holds undo and redo, the zoom and the view; the tool
  dock folds its insert tools (and, narrower, the hand and the pen) into one menu. The header above the View
  (the server's name, the tool, "App") is the host's chrome: a server does not draw or hide it.
- The View is a page zoom shell (below): the document the host loads holds the Studio in a
  `srcdoc` frame of the same HTML and relays the App's messages. At 100% nothing changes.

### Page zoom shell (hosts that zoom the whole page)

Some hosts zoom the whole page that shows the Studio on Cmd/Ctrl + = / −, Cmd/Ctrl + wheel or a
trackpad pinch, instead of letting the page have those keys. That happens in an app that embeds
the page in its own browser engine and handles the keys before the page (OpenCode Desktop does so
for its embeds and its MCP App Views), and the zoom is kept per site. The page cannot block it,
only undo it. With the shell, the Studio stays at 100% and each zoom step zooms the canvas
instead, around the pointer; a jump back to 100% (Cmd/Ctrl + 0) is the canvas's 100%. A host
whose keys reach the page does not need it.

The top document becomes a shell: the Studio loads in a frame sized `100vw * zoom` with CSS
`zoom: 1 / zoom`. Chromium passes a frame's CSS zoom on to its document, so inside it
`devicePixelRatio`, `innerWidth`, pointer coordinates, element rects and style px agree as at
100%: popovers, drags and overlays land right. (CSS `zoom` on `<html>` or a `transform: scale`
wrapper do not do this: Chromium keeps pointer coordinates and rects in viewport px there.) The
shell reads the zoom from `devicePixelRatio` against a base (`devicePixelRatio` at 100%), snapped
to Chromium's levels (25% to 500%). The base comes from the host's width for the page when it
gives one (`calibrate`), else a base saved earlier (`localStorage`, skipped when it throws), else
`outerWidth / innerWidth` in a top-level window, else the screen scale that needs the smallest
zoom. A change of `devicePixelRatio` with `innerWidth` changing too is a zoom step; with
`innerWidth` unchanged it is another screen. It never asks which host it runs in.

A page served from an address (the frame loads the same address again):

```tsx
mountStudio(element, { api: httpStudioApi(), host, pageZoom: true })
```

`mountStudio` makes the top document the shell (it returns it as `pageZoom`) and, in the frame,
mounts the Studio. `pageZoom` also takes the shell's options. Without it, nothing changes.

A host that needs more of the shell (its own messages, the width it shows the page at) uses the
parts:

```tsx
import {
  isPageZoomFrame,
  mountStudio,
  startPageZoomInput,
  startPageZoomShell,
} from '@canvas4agents/studio'

if (!isPageZoomFrame()) {
  const shell = startPageZoomShell({
    src: location.href, // or srcdoc: pageZoomSrcdoc() for a page that is one inline file
    focus: true, // the page is a whole panel: the Studio takes the keyboard when it loads
    onStep: () => redrawSoon(), // each page zoom step, after the Studio got it
  })
  onPanelWidth((width) => shell.calibrate(width)) // the page's width in screen points, if known
  // shell.frame is the Studio's frame: pass it the host's own events.
} else {
  startPageZoomInput()
  mountStudio(root, {
    api,
    host,
    // Optional: skip a step the host already applied for the same key.
    onPageZoomStep: (step) => claimZoom(step),
  })
}
```

- `startPageZoomShell(options)`: `src` or `srcdoc`; `relay: true` for an MCP App View (below);
  `storage` (`null` to keep nothing); `onStep`, `onChange` (`{ zoom, base, source }`); `onFail`,
  called when the frame loads but its Studio never connects (a policy that blocks its scripts):
  the frame is gone and the page should start the Studio itself. Returns `{ frame, state(),
  calibrate(width), dispose() }`.
- `startPageZoomInput()`, in the frame: connects to the shell (a `MessagePort`, never the window's
  messages), turns each step into a `c4a:page-zoom` event that `StudioApp` applies, keeps the
  frame's color scheme on the frame element, and sends every Cmd/Ctrl + wheel over the bars and
  panels to the canvas, so a pinch never zooms the page. Outside a shell it does nothing.
- The math is exported as pure functions (`snapZoom`, `guessBase`, `changeOf`, `stepOf`,
  `zoomOf`, `wheelDeltaFor`, `PAGE_ZOOM_LEVELS`), and `zoomCanvasBy(ratio)` zooms the canvas
  around the pointer.

**In an MCP App View** (`relay: true`, what the View does): the frame is a `srcdoc` of the View's
own HTML (`pageZoomSrcdoc()`, taken before anything changes the document), so it works with an
opaque origin (`null`) and nothing else to load. The App runs in the frame and posts to its
parent, the shell; the shell passes every JSON-RPC message on to the host, and the host's back to
the frame, unchanged (ids included), so tool calls, `ui/message`, the model context, downloads,
links and display mode requests work as without it. Only sizes change: the host's
`containerDimensions` and `safeAreaInsets` are multiplied by the zoom for the frame, the View's
`size-changed` divided by it for the host, and both are sent again when the zoom changes. The
host's messages wait until the frame's App is up. The artboards inside keep their bridge as
before (they post to their parent with `*`, the Studio's frame).

Limits: past 500% and 25% the browser stops zooming, so the keys stop zooming the canvas until
the person goes the other way; the page cannot reset the page zoom. A pinch that the host turns
into a pinch zoom (`visualViewport.scale`) cannot be undone. Over an artboard the page does not
see the pointer, so a step zooms around the element under it (its hover outline). The sizes the
relay converts assume the host page shares the page zoom (it does when the whole frame tree is
zoomed, as Chromium does).

## Export

The Export menu (top right, ⇧⌘E; also in each artboard's "⋯" menu, next to Delete, and the
selection bubble's) saves the artboard shown, the selected element or every artboard of the file
as PNG (1x or 2x, an element optionally on a transparent background), SVG, PDF or HTML. An
artboard's header keeps settings, the findings, Design, Keep this and Chat as buttons and folds
them into its "⋯" when narrow (Keep this and the findings under 360 px, Design and Chat under
260 px). Delete there asks first. Several artboards come as one
ZIP, or one PDF with a page per artboard. It is drawn in the browser by `canvas4agents/export`
(see its limits in [canvas4agents](https://github.com/joao-cabral/canvas4agents/tree/main/packages/canvas4agents#export)).

Where the file goes: the menu's **Save** choice, **Save as…** (the default: the person picks the
folder and the name) or **In the project** (`.canvas4agents/exports/`), offered when the backend
has `saveExport` and remembered by the page. With Save as…, in order:

- A host's `download(name, blob)` on its `StudioHostAdapter` (a frame that cannot download: an
  iframe sandbox without `allow-downloads`, a desktop shell) saves it its own way, such as the
  host's own save dialog. It may answer, or resolve to, `{ name?, path?, label? }`: the status line
  says the label, else "Exported <name> in <folder>", and the Export menu lists it. `false` lets
  the browser download it; nothing means saved, as before.
- A page in its own browser tab (no host): the browser's save dialog
  (`window.showSaveFilePicker`, the File System Access API, in Chrome and Edge) with the suggested
  name and type, opened before the file is drawn (the click still counts); the browser remembers
  the folder. Closing it saves nothing. Without it (Safari, Firefox, a frame of another site), a
  normal download to the browser's Downloads folder.
- Inside a host without `download`: the backend's `saveExportAs` (the Studio server's `POST
  /api/exports/<project>/save-as?name=`, or `canvas_studio` in an MCP App). The server shows the
  system's save dialog on its machine and writes there (below); a server that cannot (over HTTP,
  remote, headless) saves in the export folder and the status line says why.
- Else the project's export folder (`saveExport`), else a browser download.

With In the project, a backend with `saveExport` (the Studio server's `POST
/api/exports/<project>?name=`) keeps it in the project's export folder, where `canvas_export`
writes too. A name taken gets `-2`, `-3`… (`saveExport` and `writeProjectFile` in
`@canvas4agents/workspace`, `numberedName` and `exportFileName` in `canvas4agents/export`).

After a save the status line gives the file and where it went ("Saved home@2x.png in Desktop"),
with **Show in Finder** (Explorer, the folder) and **Open** when the host or the server can;
"Canceled" when the person closed a dialog.

### The server's save dialog

`createStudioHandler` (and `createStudioBackend`) with `saveDialog: true` answers `saveExportAs`
with the system's own dialog, run without a shell, the request as arguments or environment
variables (`showSaveDialog`, `saveDialogCommand`, `parseSaveDialog`):

- macOS: `osascript`, `choose file name` with the default name and folder, brought to the front.
- Windows: PowerShell's `SaveFileDialog` (it asks before replacing a file).
- Linux: `zenity --file-selection --save --confirm-overwrite`, else `kdialog --getsavefilename`,
  when one is installed and there is a display.
- None over SSH, without a display or without those programs (`saveDialogTool` says why): the
  file goes to the export folder (`status: 'project'`, with the `reason`).

The page never names a path: the route takes the file and a plain name, and the server writes
only the path the dialog it opened in that same request answered (the extension of the format
added when the person dropped it). A file there is replaced only when the dialog itself asked
the person (macOS, Windows, zenity), else the new one is numbered. One dialog at a time
(`409`). The route has the rules of the others: the Studio's `Origin`, a file type a form cannot
send. The dialog opens in the folder chosen last for the project (kept in the canvas folder's
`settings.json`, with the files saved this way), else `~/Downloads`, else the home folder. A
function in `saveDialog` shows one its own way. Only a server on the person's own machine should
turn it on, as `@canvas4agents/mcp` does over stdio and with `--studio`.

The top right menu lists the project's recent exports (newest first, up to 10: the folder and
the files saved with the server's dialog, `GET /api/exports/<project>`, and what this page saved),
with Open and Reveal in folder. They come from the host's `openExport(item)` /
`revealExport(item)`, else from the server when `createStudioHandler` gets `openExports: true`
(the system's `open` / `open -R`, `explorer`, `xdg-open`, started without a shell,
`openerCommand`; only files of the export folder, never a link, and the files the project
remembers as saved with its dialog), as `@canvas4agents/mcp --studio` does. An action nobody
provides is not shown.

See the [changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md).

## License

MIT
