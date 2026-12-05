# canvas4agents

The sandboxed canvas where AI agents and humans edit HTML together.

**Status: alpha.** The framework-free core (bridge, protocol, channel, history, resize helpers)
and the React components (`canvas4agents/react`) are here. The agent/MCP contract comes next.
APIs may change before 1.0.

- Edit AI-generated HTML safely: every artboard runs in an isolated, sandboxed iframe.
- Agents edit without wiping your hand edits: selector-based operations with version checks.
- Lightweight: artboards out of view sleep as thumbnails.
- Works with any agent: one contract over a JS API, MCP and HTTP.

```sh
npm install canvas4agents
```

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
sleeping stills, selection with a bubble, an inspector, layers, comments and a preview mode.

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

## Example

```sh
npm install
npm run dev # opens examples/basic
npm run dev:react # opens examples/react
```

## License

MIT
