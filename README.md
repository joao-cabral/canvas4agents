# canvas4agents

The sandboxed canvas where AI agents and humans edit HTML together.

**Status: alpha — core only.** The framework-free core (bridge, protocol, channel, history,
resize helpers) is here. The React components and the agent/MCP contract come next. APIs may
change before 1.0.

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

## Example

```sh
npm install
npm run dev # opens examples/basic
```

## License

MIT
