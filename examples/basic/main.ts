import {
  ArtboardChannel,
  type ArtboardChannelEvent,
  type ArtboardNode,
  type ArtboardRect,
  type ArtboardResult,
  createArtboardSrcDoc,
  createHistory,
  DEFAULT_COLORS,
  pushHistory,
  stepHistory,
} from 'canvas4agents'

const SAMPLE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Sample page</title>
<style>
  body { margin: 0; font-family: Georgia, serif; color: #1f2937; }
  .hero { padding: 72px 48px; background: #fef3c7; text-align: center; }
  .hero h1 { margin: 0 0 16px; font-size: 48px; }
  .hero p { margin: 0 auto 24px; max-width: 560px; font-size: 18px; }
  .button { display: inline-block; padding: 12px 24px; border-radius: 999px; background: #1f2937; color: #fff; text-decoration: none; }
  .features { display: flex; gap: 24px; padding: 48px; }
  .feature { flex: 1; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px; }
  .feature h2 { margin: 0 0 8px; font-size: 20px; }
</style>
</head>
<body>
  <section class="hero">
    <h1>Edit me, <em>by hand</em></h1>
    <p>Click any element to select it. Double-click a text to edit it in place.</p>
    <a class="button" href="#features">See features</a>
  </section>
  <section class="features" id="features">
    <div class="feature"><h2>Sandboxed</h2><p>The page runs in an isolated iframe.</p></div>
    <div class="feature"><h2>Clean output</h2><p>Export gives back plain HTML.</p></div>
    <div class="feature"><h2>Undo</h2><p>Every change is one step.</p></div>
  </section>
</body>
</html>`

function byId<T extends HTMLElement>(id: string) {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Missing #${id}`)
  return element as T
}

const source = byId<HTMLTextAreaElement>('source')
const output = byId<HTMLTextAreaElement>('output')
const iframe = byId<HTMLIFrameElement>('artboard')
const hoverBox = byId<HTMLDivElement>('hover')
const selectedBox = byId<HTMLDivElement>('selected')
const indicator = byId<HTMLDivElement>('indicator')
const selectionLabel = byId<HTMLParagraphElement>('selection')
const colorInput = byId<HTMLInputElement>('color')
const backgroundInput = byId<HTMLInputElement>('background')
const editButton = byId<HTMLButtonElement>('edit')
const removeButton = byId<HTMLButtonElement>('remove')
const undoButton = byId<HTMLButtonElement>('undo')
const redoButton = byId<HTMLButtonElement>('redo')

document.documentElement.style.setProperty('--selection', DEFAULT_COLORS.selection)
document.documentElement.style.setProperty('--hover', DEFAULT_COLORS.hover)

source.value = SAMPLE
let history = createHistory(SAMPLE)
let selected: ArtboardNode | null = null
/** Path to select again after a reload (undo/redo rebuild the document). */
let reselectPath: string | null = null

const channel = new ArtboardChannel(iframe, { onEvent: handleEvent })

function mount(html: string) {
  setSelection(null)
  place(hoverBox, null)
  iframe.srcdoc = createArtboardSrcDoc(html, { origin: window.location.origin })
}

function place(box: HTMLElement, rect: ArtboardRect | null | undefined) {
  if (!rect) {
    box.style.display = 'none'
    return
  }
  box.style.display = 'block'
  box.style.left = `${rect.x}px`
  box.style.top = `${rect.y}px`
  box.style.width = `${rect.width}px`
  box.style.height = `${rect.height}px`
}

/** `rgb(1, 2, 3)` → `#010203`; anything else (transparent, gradients) → the fallback. */
function toHex(color: string | undefined, fallback: string) {
  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color ?? '')
  if (!match || match[4] === '0') return fallback
  return `#${match
    .slice(1, 4)
    .map((part) => Number(part).toString(16).padStart(2, '0'))
    .join('')}`
}

function setSelection(node: ArtboardNode | null) {
  selected = node
  place(selectedBox, node?.rect)
  const disabled = !node
  colorInput.disabled = disabled
  backgroundInput.disabled = disabled
  removeButton.disabled = disabled || node?.tag === 'body'
  editButton.disabled = !node?.editableText
  if (!node) {
    selectionLabel.textContent = 'Nothing selected'
    return
  }
  const classes = node.classes.length ? `.${node.classes.join('.')}` : ''
  selectionLabel.textContent = `<${node.tag}${node.id ? `#${node.id}` : ''}${classes}> ${node.text}`
  colorInput.value = toHex(node.styles.color, '#000000')
  backgroundInput.value = toHex(node.styles['background-color'], '#ffffff')
}

function updateHistoryButtons() {
  undoButton.disabled = history.undo.length === 0
  redoButton.disabled = history.redo.length === 0
}

/** Every change answers with the clean HTML: that answer becomes one history step. */
async function commit(pending: Promise<ArtboardResult>) {
  const result = await pending
  if (result.ok && typeof result.html === 'string' && result.html !== history.current) {
    pushHistory(history, result.html)
    updateHistoryButtons()
  }
  if (result.selection !== undefined) setSelection(result.selection)
  return result
}

function step(direction: 'undo' | 'redo') {
  const html = stepHistory(history, direction)
  if (html === undefined) return
  reselectPath = selected?.path ?? null
  mount(html)
  updateHistoryButtons()
}

function editText(nodeId: string) {
  void commit(channel.send({ type: 'editText', nodeId }))
}

function handleEvent(event: ArtboardChannelEvent) {
  switch (event.type) {
    case 'ready':
    case 'size':
      iframe.style.height = `${Math.max(200, event.height)}px`
      if (event.type === 'ready' && reselectPath !== null) {
        const path = reselectPath
        reselectPath = null
        void channel.send({ type: 'select', path }).then((result) => {
          setSelection(result.selection ?? null)
        })
      }
      break
    case 'hover':
      place(hoverBox, event.node?.rect)
      break
    case 'select':
      setSelection(event.node)
      break
    case 'rects':
      place(selectedBox, event.selected)
      place(hoverBox, event.hovered)
      break
    case 'dblclick':
      editText(event.nodeId)
      break
    case 'drag':
      place(indicator, event.indicator)
      break
    case 'drop':
      void commit(
        channel.send({
          type: 'move',
          nodeId: event.nodeId,
          targetId: event.targetId,
          position: event.position,
        }),
      )
      break
    case 'freeDrop':
      void commit(
        channel.send({
          type: 'applyStyle',
          nodeId: event.nodeId,
          declarations: event.declarations,
        }),
      )
      break
    case 'key':
      if (event.phase === 'down') handleShortcut(event)
      break
  }
}

type Shortcut = { key: string; meta: boolean; ctrl: boolean; shift: boolean }

/** Shortcuts arrive from the iframe (forwarded `key` events) and from the host page. */
function handleShortcut(event: Shortcut) {
  const modified = event.meta || event.ctrl
  const key = event.key.toLowerCase()
  if (modified && key === 'z') step(event.shift ? 'redo' : 'undo')
  else if (modified && key === 'y') step('redo')
  else if ((event.key === 'Delete' || event.key === 'Backspace') && selected) removeSelected()
  else if (event.key === 'Escape' && selected) {
    void channel.send({ type: 'select' }).then(() => setSelection(null))
  }
}

function removeSelected() {
  if (!selected || selected.tag === 'body') return
  void commit(channel.send({ type: 'remove', nodeId: selected.nodeId }))
}

function styleSelected(property: string, value: string, preview: boolean) {
  if (!selected) return
  const pending = channel.send({
    type: 'applyStyle',
    nodeId: selected.nodeId,
    declarations: { [property]: value },
    preview,
  })
  // A preview changes the DOM without a history step; the final `change` commits once.
  if (preview) {
    void pending.then((result) => {
      if (result.selection) place(selectedBox, result.selection.rect)
    })
  } else void commit(pending)
}

colorInput.addEventListener('input', () => styleSelected('color', colorInput.value, true))
colorInput.addEventListener('change', () => styleSelected('color', colorInput.value, false))
backgroundInput.addEventListener('input', () =>
  styleSelected('background-color', backgroundInput.value, true),
)
backgroundInput.addEventListener('change', () =>
  styleSelected('background-color', backgroundInput.value, false),
)
editButton.addEventListener('click', () => {
  if (selected) editText(selected.nodeId)
})
removeButton.addEventListener('click', removeSelected)
undoButton.addEventListener('click', () => step('undo'))
redoButton.addEventListener('click', () => step('redo'))

byId<HTMLButtonElement>('load').addEventListener('click', () => {
  history = createHistory(source.value)
  updateHistoryButtons()
  mount(source.value)
})

byId<HTMLButtonElement>('export').addEventListener('click', async () => {
  const result = await channel.send({ type: 'serialize' })
  output.value = result.ok && result.html ? result.html : `Export failed: ${result.error}`
})

document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null
  if (target && /^(TEXTAREA|INPUT)$/.test(target.tagName)) return
  handleShortcut({
    key: event.key,
    meta: event.metaKey,
    ctrl: event.ctrlKey,
    shift: event.shiftKey,
  })
})

mount(SAMPLE)
updateHistoryButtons()
