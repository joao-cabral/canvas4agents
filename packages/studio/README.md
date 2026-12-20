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

Files download through the browser (`<a download>`). A host whose frame cannot download (an
iframe sandbox without `allow-downloads`, a desktop shell) implements `download(name, blob)` on
its `StudioHostAdapter` and saves the file its own way; returning `false` lets the browser
download it.

See the [changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md).
