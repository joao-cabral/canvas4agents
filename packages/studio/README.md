# @canvas4agents/studio

The Studio of [canvas4agents](https://github.com/joao-cabral/canvas4agents): an app to see and
edit a project's canvas files with an agent, and the local server that serves it.

**Status: alpha.** APIs may change before 1.0.

The quickest way to use it is through the MCP server:

```sh
claude mcp add canvas4agents -- npx -y @canvas4agents/mcp --studio
```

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
- **Origin on every change**: `POST`, `PUT`, `PATCH` and `DELETE` (saving an export and Open /
  Reveal included) need an `Origin` header equal to the server's own origin (`origin`, else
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

### Without HTTP

`createStudioBackend({ workspace, … })` does what the routes do, with no request or response:
one method per op (`state`, `createFile`, `saveArtboard`, `keepProposal`, `comments`,
`saveExport`, `activity`, `stop`…, listed in `STUDIO_OPS`), each taking an object of arguments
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
`artboard`, `comment` and `choice` messages with a note for its agent, and can send `canvas` (show
a project or file) and `submitted`.

## Export

The Export menu (top right, ⇧⌘E; also in each artboard's header and the selection bubble) saves
the artboard shown, the selected element or every artboard of the file as PNG (1x or 2x, an
element optionally on a transparent background), SVG, PDF or HTML. Several artboards come as one
ZIP, or one PDF with a page per artboard. It is drawn in the browser by `canvas4agents/export`
(see its limits in the main README).

Where the file goes, in order:

- A host's `download(name, blob)` on its `StudioHostAdapter` (a frame that cannot download: an
  iframe sandbox without `allow-downloads`, a desktop shell) saves it its own way. It may answer,
  or resolve to, `{ name?, path?, label? }`: the status line says the label, else "Exported
  <name> in <folder>", and the Export menu lists it. `false` lets the browser download it; nothing
  means saved, as before.
- Without one, a backend with `saveExport` (the Studio server's `POST /api/exports/<project>?name=`)
  keeps it in the project's export folder, `.canvas4agents/exports/`, where `canvas_export`
  writes too. A name taken gets `-2`, `-3`… (`saveExport` and `writeProjectFile` in
  `@canvas4agents/workspace`, `numberedName` and `exportFileName` in `canvas4agents/export`).
- Else the browser downloads it (`<a download>`), as on a page with `memoryStudioApi`.

The top right menu lists the project's recent exports (newest first, up to 10: the folder,
`GET /api/exports/<project>`, and what this page saved), with Open and Reveal in folder. They
come from the host's `openExport(item)` / `revealExport(item)`, else from the server when
`createStudioHandler` gets `openExports: true` (the system's `open` / `open -R`, `explorer`,
`xdg-open`, started without a shell, `openerCommand`; only files of the export folder, never a
link), as `@canvas4agents/mcp --studio` does. An action nobody provides is not shown.

See the [changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md).
