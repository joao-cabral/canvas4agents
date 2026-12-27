import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { createHistory, pushHistory, stepHistory } from './history.js'
import {
  type ArtboardResult,
  COMMAND_KEY,
  EVENT_KEY,
  sanitizeArtboardEvent,
  sanitizeArtboardNode,
} from './protocol.js'
import {
  type ArtboardBridgeConfig,
  artboardGuides,
  bridgeTargetOrigin,
  createArtboardSrcDoc,
  DEFAULT_CSP,
  isolateHtml,
} from './srcdoc.js'

const PAGE = `<!DOCTYPE html>
<html lang="en"><head><title>Charger</title>
<style>:root{--accent:#c6f432}.hero{min-height:100vh;padding:24px}</style></head>
<body><section id="hero" class="hero" data-c4a-section="hero"><h1>Hello <strong>world</strong></h1>
<a href="#buy" data-c4a-cta="checkout">Buy</a></section>
<section id="buy" data-c4a-section="offer"><p>Offer</p></section></body></html>`

const BASE_CSS = 'h1,h2,h3{color:var(--base-headline,inherit)}'

// Global: a late answer from a previous test with a repeated id would match the old answer.
let sequence = 0

// Listeners the bridge put on the window and document: removed after each test, otherwise one
// test's bridge would keep answering the next test's commands.
const bridgeListeners: Array<() => void> = []
afterEach(() => {
  for (const remove of bridgeListeners.splice(0)) remove()
})

function runBridgeScript(script: string) {
  const onWindow = vi.spyOn(window, 'addEventListener')
  const onDocument = vi.spyOn(document, 'addEventListener')
  try {
    new Function(script)()
  } finally {
    for (const [type, listener, options] of onWindow.mock.calls) {
      bridgeListeners.push(() => window.removeEventListener(type, listener, options))
    }
    for (const [type, listener, options] of onDocument.mock.calls) {
      bridgeListeners.push(() => document.removeEventListener(type, listener, options))
    }
    onWindow.mockRestore()
    onDocument.mockRestore()
  }
}

/**
 * Runs the bridge in jsdom's document as it runs in the iframe: the HTML the `srcdoc` would have,
 * and the `<script data-c4a-bridge>` executed separately (imported scripts do not run). Here
 * `window.parent === window`, so answers come back to the same window.
 */
function loadBridge(html: string, options: Partial<ArtboardBridgeConfig> = {}) {
  const srcDoc = createArtboardSrcDoc(html, {
    origin: window.location.origin,
    viewportHeight: 900,
    baseCss: BASE_CSS,
    ...options,
  })
  const parsed = new DOMParser().parseFromString(srcDoc, 'text/html')
  document.replaceChild(document.importNode(parsed.documentElement, true), document.documentElement)
  const prefix = options.attributePrefix ?? 'c4a'
  const script = document.querySelector(`script[data-${prefix}-bridge]`)?.textContent ?? ''
  runBridgeScript(script)
  return function send(command: Record<string, unknown>) {
    const id = `cmd-${++sequence}`
    return new Promise<ArtboardResult>((resolve) => {
      const listen = (event: MessageEvent) => {
        const parsed = sanitizeArtboardEvent(event.data)
        if (parsed?.type !== 'result' || parsed.id !== id) return
        window.removeEventListener('message', listen)
        resolve(parsed.result)
      }
      window.addEventListener('message', listen)
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { [COMMAND_KEY]: 'command', id, command },
          source: window,
        }),
      )
    })
  }
}

function heading() {
  const nodeId = document.querySelector('h1')?.getAttribute('data-c4a-node')
  if (!nodeId) throw new Error('the bridge did not mark the h1')
  return nodeId
}

// The HTML the bridge returns is stored as a version of the document: what it puts in the
// document to edit (ephemeral id, contenteditable, its own script, the CSP, pinned vh) must not
// leak into it.
describe('artboard bridge', () => {
  test('the preview scrolls a page that locks the window, and leaves the others alone', () => {
    const page = (css: string) =>
      `<html><head><style>${css}</style></head><body><p>Tall</p></body></html>`
    const root = () => document.documentElement.style.overflowY

    loadBridge(page('body { overflow-x: hidden; overflow-y: hidden }'), { mode: 'prototype' })
    expect(root()).toBe('auto')
    loadBridge(page('html { overflow-x: hidden; overflow-y: hidden }'), { mode: 'prototype' })
    expect(root()).toBe('auto')
    loadBridge(page('p { color: red }'), { mode: 'prototype' })
    expect(root()).toBe('')
    // The canvas saves the page: nothing of this may reach it.
    loadBridge(page('body { overflow-x: hidden; overflow-y: hidden }'))
    expect(root()).toBe('')
  })

  // Scroll mode: the page scrolls like a browser. If the bridge captured the wheel again, the page
  // would stay still with no error at all.
  test('with scroll, the wheel stays with the page and every scroll notifies the host', async () => {
    // Bridges from previous tests still listen on this window: count only what this one registers.
    const registered: string[] = []
    const add = window.addEventListener.bind(window)
    window.addEventListener = ((type: string, ...rest: [never, never]) => {
      registered.push(type)
      return add(type, ...rest)
    }) as typeof window.addEventListener
    try {
      loadBridge(PAGE, { scroll: true })
    } finally {
      window.addEventListener = add
    }
    expect(registered).not.toContain('wheel')
    expect(registered).toContain('scroll')

    const scrolled = nextEvent('scroll')
    window.dispatchEvent(new Event('scroll'))
    expect(await scrolled).toEqual({ type: 'scroll', y: 0 })
  })

  test('edits come back as the author HTML, with nothing from the bridge, and reopen identical', async () => {
    const send = loadBridge(PAGE)
    // The base CSS applies on the artboard, before the author CSS (which wins).
    const styles = [...document.querySelectorAll('style')]
    const base = styles.findIndex((style) => style.textContent === BASE_CSS)
    expect(styles[base]?.hasAttribute('data-c4a-base')).toBe(true)
    expect(base).toBeLessThan(styles.findIndex((style) => style.textContent?.includes('.hero{')))

    const styled = await send({
      type: 'applyStyle',
      nodeId: heading(),
      declarations: { color: 'red' },
    })
    expect(styled.ok).toBe(true)

    // A text edit only answers when it ends (Enter), with the HTML already clean.
    const edited = send({ type: 'editText', nodeId: heading() })
    const h1 = document.querySelector('h1')
    expect(h1?.getAttribute('contenteditable')).toBeTruthy()
    if (h1?.firstChild) h1.firstChild.textContent = 'Hi '
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    const html = (await edited).html ?? ''

    expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
    expect(html).toContain('<h1 style="color: red;">Hi <strong>world</strong></h1>')
    expect(html).toContain('min-height:100vh')
    expect(html).toContain('data-c4a-cta="checkout"')
    for (const leak of [
      'data-c4a-node',
      'data-c4a-bridge',
      'data-c4a-base',
      '--base-headline',
      'data-c4a-editing',
      'contenteditable',
      'Content-Security-Policy',
    ]) {
      expect(html).not.toContain(leak)
    }

    // Reopening the saved HTML and saving again without changes gives the same text.
    const again = await loadBridge(html)({ type: 'serialize' })
    expect(again.html).toBe(html)
  })

  // Lazy images and the on-demand icon sheet are canvas-only: a saved `loading="lazy"` would change
  // the published page without anyone noticing, and an inserted icon without its sheet would be
  // blank.
  test('lazy images and the on-demand icon sheet stay out of the saved HTML', async () => {
    const page = PAGE.replace(
      '<p>Offer</p>',
      '<p>Offer</p><img src="https://x.test/a.png" alt="a"><img src="https://x.test/b.png" alt="b" loading="eager">',
    )
    const href = 'https://icons.example/icons.css'
    const send = loadBridge(page, {
      iconSheet: { href, selector: '[class*="icon-"]', detect: (html) => html.includes('icon-') },
    })
    const [lazy, eager] = [...document.querySelectorAll('img')]
    expect(lazy?.getAttribute('loading')).toBe('lazy')
    expect(lazy?.getAttribute('decoding')).toBe('async')
    expect(eager?.getAttribute('loading')).toBe('eager')
    const iconSheet = () => document.querySelector(`link[href="${href}"]`)
    expect(iconSheet()).toBeNull()

    const inserted = await send({
      type: 'insert',
      nodeId: heading(),
      html: '<i class="icon-star"></i>',
    })
    const html = inserted.html ?? ''
    expect(html).toContain('<img src="https://x.test/a.png" alt="a">')
    expect(html).toContain('<img src="https://x.test/b.png" alt="b" loading="eager">')
    expect(html).not.toContain('data-c4a-lazy')
    expect(html).not.toContain(href)
    // The sheet goes before the author CSS, where the base would have it.
    const link = iconSheet()
    expect(link?.hasAttribute('data-c4a-base')).toBe(true)
    expect(
      link &&
        document.head
          .querySelector('style:not([data-c4a-bridge]):not([data-c4a-base])')
          ?.compareDocumentPosition(link),
    ).toBe(Node.DOCUMENT_POSITION_PRECEDING)

    // The author sets the attribute: it becomes the page's and comes back in the HTML.
    const nodeId = lazy?.getAttribute('data-c4a-node')
    const set = await send({ type: 'setAttribute', nodeId, name: 'loading', value: 'lazy' })
    expect(set.html).toContain('<img src="https://x.test/a.png" alt="a" loading="lazy">')
  })

  // A mobile edit must not leak to desktop (style="") nor leave an orphan rule in the HTML.
  test('mobile styles go to @media with their own class and are cleaned up on removal', async () => {
    const send = loadBridge(PAGE)
    const nodeId = heading()

    const preview = await send({
      type: 'applyStyle',
      nodeId,
      scope: 'mobile',
      preview: true,
      declarations: { 'font-size': '30px' },
    })
    expect(preview.ok).toBe(true)
    expect(preview.html).toBeUndefined()

    const mobile = await send({
      type: 'applyStyle',
      nodeId,
      scope: 'mobile',
      declarations: { 'font-size': '32px', color: 'blue' },
    })
    const html = mobile.html ?? ''
    const name = /<h1 class="(c4ar-[a-z0-9]+)">/.exec(html)?.[1]
    expect(name).toBeDefined()
    expect(html).toContain('<style id="c4a-mobile-styles">')
    expect(html).toMatch(
      new RegExp(
        `@media \\(max-width: 767px\\) \\{\\s*\\.${name} \\{ font-size: 32px !important; color: blue !important; \\}`,
      ),
    )
    // The mobile rule touches nothing else: the page's vh comes back as the author wrote it.
    expect(html).toContain('min-height:100vh')

    // Duplicating gives the copy a class and a rule of its own.
    const copied = (await send({ type: 'duplicate', nodeId })).html ?? ''
    const classes = [...copied.matchAll(/<h1 class="(c4ar-[a-z0-9]+)">/g)].map((match) => match[1])
    expect(new Set(classes).size).toBe(2)
    for (const each of classes) expect(copied).toContain(`.${each} { font-size: 32px !important;`)

    // Reopening and saving again accumulates nothing.
    const reopened = loadBridge(copied)
    expect((await reopened({ type: 'serialize' })).html).toBe(copied)

    // Removing the mobile declarations deletes the rule, the class and, with no rules, the <style>.
    let cleaned = ''
    for (const h1 of [...document.querySelectorAll('h1')]) {
      const result = await reopened({
        type: 'applyStyle',
        nodeId: h1.getAttribute('data-c4a-node'),
        scope: 'mobile',
        declarations: { 'font-size': null, color: null },
      })
      cleaned = result.html ?? ''
    }
    expect(cleaned).not.toContain('c4ar-')
    expect(cleaned).not.toContain('c4a-mobile-styles')
    expect(cleaned).toContain('<h1>Hello <strong>world</strong></h1>')
  })

  // A host that already stores documents with another prefix keeps it: nothing of the default
  // prefix may show up, and its own bridge marks must still be stripped.
  test('a custom attribute prefix drives every bridge name', async () => {
    const page = PAGE.replaceAll('data-c4a-', 'data-acme-')
    const send = loadBridge(page, { attributePrefix: 'acme' })
    const nodeId = document.querySelector('h1')?.getAttribute('data-acme-node')
    const html =
      (
        await send({
          type: 'applyStyle',
          nodeId,
          scope: 'mobile',
          declarations: { color: 'blue' },
        })
      ).html ?? ''
    expect(html).toMatch(/<h1 class="acmer-[a-z0-9]+">/)
    expect(html).toContain('<style id="acme-mobile-styles">')
    expect(html).not.toMatch(/c4a|data-acme-node|data-acme-base/)
    const selected = await send({ type: 'select', path: '0.1' })
    expect(selected.selection?.marker).toEqual({ name: 'cta', value: 'checkout' })
  })

  // Outlines and the empty-block label only exist on the canvas: if they leaked, the published page
  // would get dashed lines and "Empty column" without anyone noticing in the editor.
  test('guides mark empty blocks and stay out of the saved HTML', async () => {
    // jsdom does not compute pseudo-elements: without this, every block would seem to have an
    // author `::after`.
    const computedStyle = window.getComputedStyle.bind(window)
    const noPseudo = vi.spyOn(window, 'getComputedStyle').mockImplementation((target, pseudo) =>
      pseudo
        ? new Proxy(computedStyle(target), {
            get: (style, property) =>
              property === 'content' ? 'none' : Reflect.get(style, property),
          })
        : computedStyle(target),
    )
    onTestFinished(() => noPseudo.mockRestore())
    const send = loadBridge(
      PAGE.replace(
        '</body>',
        '<section class="grid"><div class="row"><div class="col"></div>' +
          '<div class="col"></div></div></section><section data-c4a-section="custom"></section></body>',
      ),
      { structure: { row: '.row', column: '.col' } },
    )
    const guides = artboardGuides()
    expect((await send({ type: 'guides', guides })).ok).toBe(true)

    const [first, second] = [...document.querySelectorAll('.col')]
    if (!first || !second) throw new Error('missing the two .col')
    expect([first, second].map((column) => column.getAttribute('data-c4a-guide-empty'))).toEqual([
      'Empty column',
      'Empty column',
    ])
    expect(element('[data-c4a-section="custom"]').getAttribute('data-c4a-guide-empty')).toBe(
      guides.labels.section,
    )
    // A section with content has an outline (on hover), without the empty label.
    const hero = element('#hero')
    expect(hero.getAttribute('data-c4a-guide')).toBe('section')
    expect(hero.hasAttribute('data-c4a-guide-empty')).toBe(false)
    expect(document.querySelector('style[data-c4a-bridge]')).not.toBeNull()

    // Inserting with the empty column as target puts the text inside it, and it stops being empty.
    const inserted = await send({
      type: 'insert',
      html: '<p>Text</p>',
      placement: 'auto',
      targetId: nodeIdOf(first),
      position: 'inside',
    })
    const html = htmlOf(inserted)
    expect(html).toContain('<div class="col"><p>Text</p></div>')
    expect(first.hasAttribute('data-c4a-guide-empty')).toBe(false)
    expect(second.hasAttribute('data-c4a-guide-empty')).toBe(true)
    for (const leak of ['data-c4a-guide', 'Empty column', 'Empty section', 'outline:1px dashed']) {
      expect(html).not.toContain(leak)
    }
    expect((await send({ type: 'serialize' })).html).toBe(html)

    // Turning them off removes the marks and the sheet.
    await send({ type: 'guides', guides: null })
    expect(document.querySelector('[data-c4a-guide]')).toBeNull()
  })

  // The space keydown (pan) may leave before the edit opens, because `editText` arrives later.
  // Without the keyup the host's pan mode stayed on and its drag layer covered the artboards.
  test('releasing space while a text is being edited reaches the host', async () => {
    const send = loadBridge(PAGE)
    // Bridges from previous tests also listen on this window and start editing with this one: none
    // may swallow the keyup.
    void send({ type: 'editText', nodeId: heading() })
    expect(document.querySelector('h1')?.getAttribute('contenteditable')).toBeTruthy()
    const released = nextEvent('key')
    window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }))
    expect(await released).toMatchObject({ phase: 'up', key: ' ' })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  })

  // Between the double click (or the insert click) and the host's `editText` there is a round
  // trip: what the person types meanwhile must not vanish ("New" became "ew") nor become a canvas
  // shortcut.
  test('keys typed before the edit opens go into the text', async () => {
    // jsdom does not implement `window.focus` (the bridge focuses its own window on click).
    window.focus = () => undefined
    const send = loadBridge(PAGE)
    const h1 = element('h1')
    h1.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    for (const key of ['N', 'o']) window.dispatchEvent(new KeyboardEvent('keydown', { key }))
    void send({ type: 'editText', nodeId: heading() })
    expect(h1.textContent).toBe('No')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  })

  // A thumbnail replaces the iframe: if it loaded the network, carried scripts or the ephemeral
  // id, or if a vanished image let the layout shift, a "sleeping" artboard would lie about the page
  // until it woke up. Without a canvas it must refuse (the host keeps the artboard live).
  test('thumbnail: SVG with no network or script, media at its size, tall page shrinks to the cap', async () => {
    const send = loadBridge(`<!DOCTYPE html><html><head>
<style>:root{--accent:#c6f432}body{margin:0}.hero{background:var(--accent)}</style></head>
<body><section class="hero"><h1>Hello</h1><img class="cover" src="https://cdn.example/a.jpg" alt="cover">
<script>window.boom = 1</script></section></body></html>`)
    const rect = {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 1024,
      bottom: 2400,
      width: 1024,
      height: 2400,
    }
    const box = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ ...rect, toJSON: () => rect } as DOMRect)
    onTestFinished(() => box.mockRestore())
    let svg = ''
    const RealImage = window.Image
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(value: string) {
        svg = decodeURIComponent(value.replace('data:image/svg+xml;charset=utf-8,', ''))
        queueMicrotask(() => this.onload?.())
      }
      removeAttribute() {}
    }
    // Double cast: `typeof Image` builds an HTMLImageElement (~350 members); the bridge only uses
    // onload/onerror/src/removeAttribute.
    window.Image = FakeImage as unknown as typeof Image
    onTestFinished(() => {
      window.Image = RealImage
    })
    const drawn: number[][] = []
    // Only the two methods the thumbnail calls, with signatures checked against the real context.
    const fake2d: Pick<CanvasRenderingContext2D, 'fillRect' | 'drawImage'> = {
      fillRect: () => undefined,
      drawImage: (_image: CanvasImageSource, ...size: number[]) => {
        drawn.push(size)
      },
    }
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fake2d as CanvasRenderingContext2D)
    HTMLCanvasElement.prototype.toBlob = (done) => {
      done(new Blob(['webp'], { type: 'image/webp' }))
    }
    onTestFinished(() => context.mockRestore())

    const result = await send({ type: 'thumbnail', width: 256, maxHeight: 400 })
    expect(result.ok).toBe(true)
    // 1024 px at 1/4 would be 600 px tall: above the cap, the scale drops to fit the whole page.
    expect(result.thumbnail).toMatchObject({
      height: 400,
      pageWidth: 1024,
      pageHeight: 2400,
      fullHeight: 2400,
    })
    expect(result.thumbnail?.blob.type).toBe('image/webp')
    expect(drawn).toEqual([[0, 0, result.thumbnail?.width, 400]])
    // The image is born at the output size: rasterizing the whole page to shrink it afterwards was
    // a ~100 MB peak inside the iframe.
    expect(svg).toMatch(
      new RegExp(
        `^<svg[^>]*width="${result.thumbnail?.width}" height="400" viewBox="0 0 1024 2400"`,
      ),
    )
    expect(svg).toContain('<foreignObject')
    expect(svg).not.toContain('https://cdn.example')
    expect(svg).not.toContain('<script')
    expect(svg).not.toContain('data-c4a-node')
    // The author's `:root` applies to the copy's <html> (in an SVG, :root would be the <svg>).
    expect(svg).toContain('.c4a-thumb-root')
    expect(svg).toMatch(/class="c4a-thumb-root"/)
    expect(svg).toMatch(/<div class="cover"[^>]*width:1024px!important;height:2400px!important/)

    context.mockReturnValue(null)
    expect(await send({ type: 'thumbnail' })).toMatchObject({ ok: false, error: 'unsupported' })
  })

  // A capture of a page whose images were still loading came out short (the images' rows missing):
  // with `settle`, the page is measured once its images have loaded.
  test('thumbnail with settle: measured after the images load', async () => {
    const send = loadBridge(
      '<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body><main><img src="https://cdn.example/a.jpg"></main><footer>Footer</footer></body></html>',
    )
    let height = 1000
    const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
      const rect = { x: 0, y: 0, top: 0, left: 0, right: 1024, bottom: height, width: 1024, height }
      return { ...rect, toJSON: () => rect } as DOMRect
    })
    onTestFinished(() => box.mockRestore())
    const image = document.querySelector('img') as HTMLImageElement
    Object.defineProperty(image, 'complete', { configurable: true, get: () => false })
    const RealImage = window.Image
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
      removeAttribute() {}
    }
    window.Image = FakeImage as unknown as typeof Image
    onTestFinished(() => {
      window.Image = RealImage
    })
    const fake2d: Pick<CanvasRenderingContext2D, 'fillRect' | 'drawImage'> = {
      fillRect: () => undefined,
      drawImage: () => undefined,
    }
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fake2d as CanvasRenderingContext2D)
    onTestFinished(() => context.mockRestore())
    HTMLCanvasElement.prototype.toBlob = (done) => {
      done(new Blob(['webp'], { type: 'image/webp' }))
    }

    let answered = false
    const pending = send({ type: 'thumbnail', width: 512, maxHeight: 4096, settle: true }).then(
      (result) => {
        answered = true
        return result
      },
    )
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(answered).toBe(false)
    // The image arrives and the page grows.
    height = 3000
    image.dispatchEvent(new Event('load'))
    const result = await pending
    expect(result.thumbnail).toMatchObject({ pageHeight: 3000, fullHeight: 3000 })
  })

  // Without its linked sheets a page has another height: told, the whole canvas moved for it.
  test('a page has no height until its linked style sheets came', async () => {
    const heights: [string, number][] = []
    const listen = (event: MessageEvent) => {
      const type = event.data?.[EVENT_KEY]
      if (type === 'ready' || type === 'size') heights.push([type, event.data.height])
    }
    window.addEventListener('message', listen)
    onTestFinished(() => window.removeEventListener('message', listen))
    const box = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
      const rect = { x: 0, y: 0, top: 0, left: 0, right: 9, bottom: 700, width: 9, height: 700 }
      return { ...rect, toJSON: () => rect } as DOMRect
    })
    onTestFinished(() => box.mockRestore())
    loadBridge(
      '<!DOCTYPE html><html><head><link rel="stylesheet" href="https://cdn.example/a.css"></head><body><p>Text</p></body></html>',
    )
    await new Promise((resolve) => setTimeout(resolve, 60))
    // Bridges of the tests before still measure this window, but only this one says it is ready.
    expect(heights.filter(([type]) => type === 'ready')).toEqual([['ready', 0]])
    document.querySelector('link')?.dispatchEvent(new Event('load'))
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(heights.at(-1)).toEqual(['size', 716])
  })

  // A <canvas> lies behind or over text: a grey box in its place hid the page's text.
  test('thumbnail: a canvas is copied, and one that cannot be read stays clear', async () => {
    const send = loadBridge(
      '<!DOCTYPE html><html><body><canvas id="ok" width="10" height="10"></canvas><canvas id="tainted" width="10" height="10"></canvas><p>Text</p></body></html>',
    )
    let svg = ''
    const RealImage = window.Image
    class FakeImage {
      onload: (() => void) | null = null
      set src(value: string) {
        svg = decodeURIComponent(value.replace('data:image/svg+xml;charset=utf-8,', ''))
        queueMicrotask(() => this.onload?.())
      }
      removeAttribute() {}
    }
    window.Image = FakeImage as unknown as typeof Image
    onTestFinished(() => {
      window.Image = RealImage
    })
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 10, bottom: 10, width: 10, height: 10 }
    const box = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ ...rect, toJSON: () => rect } as DOMRect)
    onTestFinished(() => box.mockRestore())
    const data = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      if (this.id === 'tainted') throw new Error('SecurityError')
      return 'data:image/png;base64,AAAA'
    })
    onTestFinished(() => data.mockRestore())
    await send({ type: 'thumbnail' })
    expect(svg).toMatch(/<img[^>]*id="ok"[^>]*src="data:image\/png;base64,AAAA"/)
    expect(svg).toMatch(/<div id="tainted"/)
    expect(svg).not.toContain('#e5e7eb')
  })

  // An export is drawn in the host from this copy: it must carry no script or handler, keep the
  // images' addresses for the host to inline, mark the element exported and give its box.
  test('exportSnapshot: XHTML body without scripts, the element marked, its box, transparency', async () => {
    const send = loadBridge(`<!DOCTYPE html><html lang="en"><head>
<style>body{margin:0}@media print{.x{color:red}}.card{padding:8px}</style></head>
<body><header onclick="boom()"><h1>Hi</h1></header><div class="card"><img src="https://cdn.example/a.png" srcset="x 2x"><p>Card</p></div>
<script>window.boom = 1</script></body></html>`)
    const rect = {
      x: 10,
      y: 20,
      top: 20,
      left: 10,
      right: 310,
      bottom: 120,
      width: 300,
      height: 100,
    }
    const box = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockReturnValue({ ...rect, toJSON: () => rect } as DOMRect)
    onTestFinished(() => box.mockRestore())
    // jsdom never loads images: as loaded, or the bridge would wait its 8 s for them.
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    onTestFinished(() => complete.mockRestore())

    const page = await send({ type: 'exportSnapshot' })
    expect(page.ok).toBe(true)
    const snapshot = page.exportSnapshot
    expect(snapshot?.body).toMatch(/^<body xmlns="http:\/\/www.w3.org\/1999\/xhtml"/)
    expect(snapshot?.body).not.toContain('<script')
    expect(snapshot?.body).not.toContain('onclick')
    expect(snapshot?.body).not.toContain('data-c4a-node')
    expect(snapshot?.body).toContain('src="https://cdn.example/a.png"')
    expect(snapshot?.body).not.toContain('srcset')
    expect(snapshot?.rootAttributes).toBe(' lang="en"')
    expect(snapshot?.viewportHeight).toBe(900)
    expect(snapshot?.rect).toBeUndefined()
    // Print rules do not hold on screen; the host's base CSS stays, as it shows on the canvas.
    const css = snapshot?.css.map((entry) => ('text' in entry ? entry.text : entry.href)).join('')
    expect(css).toContain('.card')
    expect(css).not.toContain('color: red')
    expect(css).toContain('--base-headline')

    const element = await send({ type: 'exportSnapshot', path: '1', transparent: true })
    expect(element.exportSnapshot?.rect).toEqual({ x: 10, y: 20, width: 300, height: 100 })
    expect(element.exportSnapshot?.body).toMatch(/<div class="card" data-c4a-export-target=""/)
    expect(element.exportSnapshot?.background).toBe('')
    expect(JSON.stringify(element.exportSnapshot?.css)).toContain('visibility:hidden')
    expect(await send({ type: 'exportSnapshot', path: '9' })).toMatchObject({
      ok: false,
      error: 'not_found',
    })
  })
})

/** The bridge's next event of the given type (it posts to `window.parent`, here the same window). */
function nextEvent<T extends string>(type: T) {
  return new Promise<Extract<NonNullable<ReturnType<typeof sanitizeArtboardEvent>>, { type: T }>>(
    (resolve) => {
      const listen = (event: MessageEvent) => {
        const parsed = sanitizeArtboardEvent(event.data)
        if (parsed?.type !== type) return
        window.removeEventListener('message', listen)
        resolve(parsed as Extract<NonNullable<typeof parsed>, { type: T }>)
      }
      window.addEventListener('message', listen)
    },
  )
}

function element(selector: string) {
  const found = document.querySelector(selector)
  if (!found) throw new Error(`no ${selector}`)
  return found
}

/** HTML of the answer; without it the test would compare with '' and pass by mistake. */
function htmlOf(result: ArtboardResult) {
  if (typeof result.html !== 'string') throw new Error('answer without html')
  return result.html
}

/** Id the bridge put on the element; without it the command would go with an empty node. */
function nodeIdOf(target: Element) {
  const id = target.getAttribute('data-c4a-node')
  if (!id) throw new Error('element without data-c4a-node')
  return id
}

// Clicking a button used to pick the inner <span>: the panel showed "Text" instead of "Button".
describe('host options of the bridge', () => {
  test('the height counts the body px min-height, not only its children', async () => {
    const ready = nextEvent('ready')
    loadBridge(
      '<!DOCTYPE html><html><head><style>body{margin:0;min-height:700px}</style></head><body><div>Card</div></body></html>',
    )
    const { height } = await ready
    expect(height).toBeGreaterThanOrEqual(700)
  })

  test('a percentage min-height does not hold the artboard open', async () => {
    const ready = nextEvent('ready')
    loadBridge(
      '<!DOCTYPE html><html><head><style>body{margin:0;min-height:100%}</style></head><body><div>Card</div></body></html>',
    )
    const { height } = await ready
    expect(height).toBeLessThan(700)
  })

  // One bridge per test: an earlier bridge on the same window would answer the command too.
  test('the insert limit is 4000 characters by default', async () => {
    const big = `<div>${'x'.repeat(5000)}</div>`
    const result = await loadBridge(PAGE)({ type: 'insert', nodeId: heading(), html: big })
    expect(result.ok).toBe(false)
  })

  test('maxInsertHtml raises the insert limit', async () => {
    const big = `<div>${'x'.repeat(5000)}</div>`
    const send = loadBridge(PAGE, { maxInsertHtml: 8000 })
    const result = await send({ type: 'insert', nodeId: heading(), html: big })
    expect(result.ok).toBe(true)
  })
})

describe('a click picks the clickable before the text', () => {
  const CLICKS = `<!DOCTYPE html><html><head></head><body><section>
<button class="buy"><span class="label">Buy</span></button>
<p class="lead">Text <strong class="bold">strong</strong></p>
<a class="card" href="#x"><img class="photo" alt=""><h3 class="card-title">Title</h3></a>
</section></body></html>`

  test.each([
    { name: 'button text → the button', clicks: ['.label'], picked: 'button' },
    { name: 'inline run → the paragraph', clicks: ['.bold'], picked: 'p' },
    { name: 'card-link image → the link', clicks: ['.photo'], picked: 'a' },
    {
      name: 'second click enters the card link',
      clicks: ['.card-title', '.card-title'],
      picked: 'h3',
    },
    {
      name: 'second click on the button stays on the button',
      clicks: ['.label', '.label'],
      picked: 'button',
    },
  ])('$name', async ({ clicks, picked }) => {
    loadBridge(CLICKS)
    let last: Awaited<ReturnType<typeof nextEvent<'select'>>> | undefined
    for (const selector of clicks) {
      const selected = nextEvent('select')
      element(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      last = await selected
      // Bridges from previous tests listen on the same `document` and post the same click: drain
      // the queue before the next one, so it does not catch this one's late answer.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    expect(last?.node?.tag).toBe(picked)
  })
})

// Dragging a button to the top padding of a section used to throw it out of the column (a sibling
// of the container). Dragging only reorders in the flow and never writes a position.
test('dragging to the edge of a section lands inside the column, with no position', async () => {
  const send = loadBridge(`<!DOCTYPE html><html><head></head><body>
<section class="hero"><div class="column"><h1>Title</h1><p>Text</p><a class="cta" href="#c" data-c4a-cta="checkout">Buy</a></div></section>
</body></html>`)
  // jsdom has no layout: the geometry of a tall section with the column in the middle comes from here.
  const boxes: Record<string, [number, number, number, number]> = {
    '.hero': [0, 0, 1200, 1000],
    '.column': [200, 100, 800, 800],
    h1: [200, 150, 800, 100],
    p: [200, 300, 800, 100],
    '.cta': [200, 450, 200, 50],
  }
  for (const [selector, [x, y, width, height]] of Object.entries(boxes)) {
    element(selector).getBoundingClientRect = () => DOMRect.fromRect({ x, y, width, height })
  }
  // The pointer in the section's top padding, outside the column.
  document.elementFromPoint = () => element('.hero')

  const cta = element('.cta').getAttribute('data-c4a-node') ?? ''
  expect((await send({ type: 'dragStart', nodeId: cta, x: 300, y: 475 })).ok).toBe(true)
  await send({ type: 'dragMove', x: 300, y: 120 })
  const dropped = nextEvent('drop')
  await send({ type: 'dragEnd', commit: true })
  const drop = await dropped
  const moved = await send({
    type: 'move',
    nodeId: drop.nodeId,
    targetId: drop.targetId,
    position: drop.position,
  })

  const html = moved.html ?? ''
  expect(html).toContain(
    '<div class="column"><a class="cta" href="#c" data-c4a-cta="checkout">Buy</a><h1>Title</h1>',
  )
  expect(html).not.toMatch(/style=|position/)
})

// A duplicate with the same id breaks anchors and anything that finds elements by id; a component
// whose instance key is repeated gets confused with its twin. No error shows while editing.
test('duplicate gives the copy new ids and instance keys and keeps shared settings', async () => {
  const send = loadBridge(
    `<!DOCTYPE html><html><head></head><body><section id="offer-ab12cd34">
<a id="cta-11112222" href="#c" data-c4a-cta="checkout">Buy</a>
<div class="widget" data-widget-instance="blk00001" data-widget-account="acc-1"><label for="f-1">Name</label><input id="f-1"></div>
</section></body></html>`,
    { regenerateOnDuplicate: /^data-widget-instance$/ },
  )
  const section = element('section').getAttribute('data-c4a-node') ?? ''
  const html = (await send({ type: 'duplicate', nodeId: section })).html ?? ''
  const page = new DOMParser().parseFromString(html, 'text/html')
  const ids = [...page.querySelectorAll('[id]')].map((node) => node.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids).toHaveLength(6)
  const widgets = [...page.querySelectorAll('.widget')]
  const instances = widgets.map((node) => node.getAttribute('data-widget-instance'))
  expect(new Set(instances).size).toBe(2)
  expect(widgets.map((node) => node.getAttribute('data-widget-account'))).toEqual([
    'acc-1',
    'acc-1',
  ])
  const copy = page.querySelectorAll('section')[1]
  if (!copy) throw new Error('missing copied section')
  expect(copy.id).toMatch(/^offer-[a-z0-9]{8}$/)
  const copiedLabel = copy.querySelector('label')
  const copiedInput = copy.querySelector('input')
  if (!copiedLabel || !copiedInput) throw new Error('copied section lost its label or input')
  expect(copiedInput.id).not.toBe('f-1')
  expect(copiedLabel.getAttribute('for')).toBe(copiedInput.id)
})

// Atomic block (embed, player, widget): editing a child breaks the contract its runtime reads.
test('atomic block: a click picks the root, no text or command inside', async () => {
  const send = loadBridge(
    `<!DOCTYPE html><html><head></head><body><section><div class="embed" data-embed="e1"><p>Code</p></div></section></body></html>`,
    { kinds: [{ kind: 'embed', match: '.embed', atomic: true }] },
  )
  const inner = element('.embed p')
  const selected = nextEvent('select')
  inner.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  const picked = await selected
  expect(picked.node?.tag).toBe('div')
  expect(picked.node?.kind).toBe('embed')
  expect(picked.node?.editableText).toBe(false)

  const innerId = inner.getAttribute('data-c4a-node') ?? ''
  expect(await send({ type: 'setText', nodeId: innerId, text: 'x' })).toMatchObject({
    ok: false,
    error: 'atomic',
  })
  const tree = (await send({ type: 'tree' })).tree
  const embed = tree?.children[0]?.children[0]
  expect(embed?.kind).toBe('embed')
  expect(embed?.children).toEqual([])
})

// Previews and an open popup are canvas-only: if they leaked, the published page would show the box
// instead of the player (srcdoc beats src) and the popup would start open.
test('atomic previews and an open popup stay out of the saved HTML', async () => {
  const send = loadBridge(
    `<!DOCTYPE html><html><head></head><body><section>
<iframe id="v1" data-provider="video" data-video-id="abc123xyz" src="https://video.example/embed/abc123xyz"></iframe>
<div class="form-widget"><iframe class="form-frame" src="https://forms.example/custom"></iframe></div>
<div class="offer-widget" data-offer="a"></div>
<div class="popup hidden"><div class="popup-backdrop"><div class="popup-modal"><button class="popup-close">x</button><div class="popup-content"><p>Hi</p></div></div></div></div>
</section></body></html>`,
    {
      kinds: [
        { kind: 'video', match: 'iframe[data-provider]', atomic: true },
        { kind: 'form', match: '.form-widget', atomic: true },
        { kind: 'offer', match: '.offer-widget', atomic: true },
        { kind: 'popup', match: '.popup', overlay: true },
      ],
    },
  )
  await send({
    type: 'previews',
    previews: {
      video: { title: 'Video', detailAttributes: ['data-video-id'], detailPrefix: 'Video: ' },
      form: {
        title: 'Form',
        state: { selector: 'iframe', name: 'src', pattern: '/custom/[^/]+/[^/]+' },
        configured: 'Configured',
        empty: 'Not configured',
        html: '<p class="rich">Configured</p>',
        emptyHtml: '<button data-c4a-preview-action="configure">Configure</button>',
      },
      offer: {
        title: 'Offer',
        html: '<p>Drawn</p>',
        variants: {
          attribute: 'data-offer',
          html: {
            a: '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lora:wght@400;600;700&amp;display=swap"><form>Offer A</form>',
          },
        },
      },
    },
  })
  const video = element('#v1')
  // Drawn preview: a shadow root in a bridge host, with the empty-state sample.
  const host = element('.form-widget [data-c4a-preview-host]')
  expect(host.shadowRoot?.innerHTML).toContain('Configure')
  expect(element('.form-widget').hasAttribute('data-c4a-preview-rich')).toBe(true)
  expect(video.getAttribute('data-c4a-preview')).toBe('Video\nVideo: abc123xyz')
  expect(video.getAttribute('srcdoc')).toContain('abc123xyz')
  expect(element('.form-widget').getAttribute('data-c4a-preview')).toBe('Form\nNot configured')
  // Per-value preview: the host's render; a new value without a render keeps the previous one.
  const offer = element('.offer-widget')
  const offerHost = () => element('.offer-widget [data-c4a-preview-host]')
  expect(offerHost().shadowRoot?.innerHTML).toContain('<form>Offer A</form>')
  // The preview's font goes to the <head> (@font-face does not work in a shadow root), marked.
  expect(document.head.querySelector('link[data-c4a-preview-font]')?.getAttribute('href')).toBe(
    'https://fonts.googleapis.com/css2?family=Lora:wght@400;600;700&display=swap',
  )
  const changedOffer = await send({
    type: 'setAttributes',
    nodeId: nodeIdOf(offer),
    attributes: { 'data-offer': 'b' },
  })
  expect(offerHost().shadowRoot?.innerHTML).toContain('<form>Offer A</form>')
  expect(changedOffer.html).not.toMatch(/Offer A|Drawn|data-c4a-preview|family=Lora/)

  const opened = await send({ type: 'overlay', open: true })
  expect(opened.selection?.classes).toContain('popup-modal')
  expect(opened.selection?.inOverlay).toBe(true)
  expect(element('.popup').hasAttribute('data-c4a-preview-open')).toBe(true)

  const videoId = video.getAttribute('data-c4a-node') ?? ''
  const result = await send({
    type: 'setAttributes',
    nodeId: videoId,
    attributes: { 'data-video-id': 'zzz999yyy', src: 'https://video.example/embed/zzz999yyy' },
  })
  expect(result.selection?.attributes).not.toHaveProperty('data-c4a-preview')
  const html = result.html ?? ''
  expect(html).not.toMatch(/data-c4a-preview|srcdoc|Configure|Offer A/)
  expect(html).toContain('class="popup hidden"')
  expect(html).toContain('data-video-id="zzz999yyy"')
  expect(video.getAttribute('data-c4a-preview')).toBe('Video\nVideo: zzz999yyy')
})

// The CSP `<meta>` only applies to what comes after it, and the doctype must stay on top so the
// page does not fall into quirks mode.
describe('isolateHtml', () => {
  const META = `<meta http-equiv="Content-Security-Policy" content="${DEFAULT_CSP}">`
  test.each([
    {
      name: 'head with attributes',
      html: '<!doctype html><html lang="en"><head data-x="1"><script>x()</script></head><body></body></html>',
      expected: `<!doctype html><html lang="en"><head data-x="1">${META}<script>x()</script></head><body></body></html>`,
    },
    {
      name: 'no head',
      html: '<!DOCTYPE html><html><body><script>x()</script></body></html>',
      expected: `<!DOCTYPE html><html><head>${META}</head><body><script>x()</script></body></html>`,
    },
    {
      name: 'fragment with doctype',
      html: '<!doctype html><script>x()</script><p>hi</p>',
      expected: `<!doctype html><head>${META}</head><script>x()</script><p>hi</p>`,
    },
    {
      name: 'bare fragment',
      html: '<script>x()</script>',
      expected: `<head>${META}</head><script>x()</script>`,
    },
  ])('puts the policy before any content: $name', ({ html, expected }) => {
    expect(isolateHtml(html)).toBe(expected)
  })
})

// A sketch is the person's drawing over the page and lives in the page HTML, where agents read
// it: each stroke must be one undo step, land where it was drawn and leave valid, clean HTML.
describe('appendSketchStroke', () => {
  const stroke = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
    type: 'appendSketchStroke',
    path: `M${x} ${y}L${x + 40} ${y + 10}A2 2 0 0 0 ${x + 40} ${y + 14}L${x} ${y + 4}A2 2 0 0 0 ${x} ${y}Z`,
    box: { x: x - 2, y: y - 2, width: 44, height: 18 },
    color: '#dc2626',
    ...extra,
  })

  test('creates the sketch, grows it with the next stroke, one undo step each', async () => {
    const send = loadBridge(PAGE)
    const original = (await send({ type: 'serialize' })).html ?? ''
    const history = createHistory(original)

    const first = await send(stroke(100, 300))
    expect(first.ok).toBe(true)
    pushHistory(history, first.html ?? '')
    const sketches = document.querySelectorAll('svg[data-component="sketch"]')
    expect(sketches).toHaveLength(1)
    const svg = sketches[0] as SVGSVGElement
    expect(svg.parentElement).toBe(document.body)
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(svg.getAttribute('viewBox')).toBe('98 298 44 18')
    expect(svg.getAttribute('style')).toBe(
      'position:absolute;left:98px;top:298px;width:44px;height:18px;overflow:visible;pointer-events:none;z-index:2147483000',
    )

    // The second stroke goes into the same svg, whose box now covers both.
    const second = await send(stroke(20, 500))
    pushHistory(history, second.html ?? '')
    expect(document.querySelectorAll('svg[data-component="sketch"]')).toHaveLength(1)
    expect(svg.querySelectorAll('path')).toHaveLength(2)
    expect(svg.getAttribute('viewBox')).toBe('18 298 124 218')
    expect(svg.style.left).toBe('18px')

    const html = second.html ?? ''
    expect(html).toContain(
      '<svg data-component="sketch" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;left:18px;top:298px;',
    )
    expect(html).toContain(
      '<path d="M100 300L140 310A2 2 0 0 0 140 314L100 304A2 2 0 0 0 100 300Z" fill="#dc2626"></path>',
    )
    expect(html).not.toContain('data-c4a-node')
    // Reparsed, the page still has the svg as the last child of the body, with both paths.
    const reparsed = new DOMParser().parseFromString(html, 'text/html')
    const again = reparsed.body.lastElementChild
    expect(again?.namespaceURI).toBe('http://www.w3.org/2000/svg')
    expect(again?.querySelectorAll('path')).toHaveLength(2)

    // Undo removes one stroke at a time.
    expect(stepHistory(history, 'undo')).toBe(first.html)
    expect(stepHistory(history, 'undo')).toBe(original)
  })

  test('newSketch starts another svg; bad strokes are refused', async () => {
    const send = loadBridge(PAGE)
    await send(stroke(10, 10))
    await send(stroke(10, 60, { newSketch: true }))
    expect(document.querySelectorAll('body > svg[data-component="sketch"]')).toHaveLength(2)

    for (const bad of [
      { path: 'M0 0<script>' },
      { path: 'M0 0" onload="x' },
      { color: 'red;background:url(x)' },
      { box: { x: 0, y: 0, width: -1, height: 1 } },
      { box: { x: Number.NaN, y: 0, width: 1, height: 1 } },
    ]) {
      expect(await send(stroke(0, 0, bad))).toMatchObject({ ok: false, error: 'invalid' })
    }
  })

  test('counts from the body when the body is positioned', async () => {
    const send = loadBridge(PAGE.replace('<body>', '<body style="position:relative">'))
    const body = document.body
    vi.spyOn(body, 'getBoundingClientRect').mockReturnValue(new DOMRect(8, 30, 800, 600))
    await send(stroke(100, 300))
    const svg = document.querySelector('svg[data-component="sketch"]') as SVGSVGElement
    // Page box 98,298 minus the body's corner 8,30; the viewBox stays in page px.
    expect(svg.style.left).toBe('90px')
    expect(svg.style.top).toBe('268px')
    expect(svg.getAttribute('viewBox')).toBe('98 298 44 18')
  })
})

// The descriptor becomes context for panels and agents: the page can forge it through the same bridge.
describe('sanitizeArtboardNode', () => {
  const valid = {
    nodeId: 'n12',
    path: '0.1',
    tag: 'h1',
    rect: { x: 0, y: 10, width: 100, height: 40 },
  }

  test.each([
    { name: 'nodeId out of format', patch: { nodeId: 'n1"] , body' } },
    { name: 'tag with markup', patch: { tag: 'h1><img' } },
    { name: 'invalid path', patch: { path: '../1' } },
    { name: 'rect without numbers', patch: { rect: { x: 'a', y: 0, width: 1, height: 1 } } },
  ])('drops $name', ({ patch }) => {
    expect(sanitizeArtboardNode({ ...valid, ...patch })).toBeNull()
  })

  test('rebuilds the rest with limits, no handlers and no prototype', () => {
    const node = sanitizeArtboardNode({
      ...valid,
      text: 'x'.repeat(10_000),
      rect: { x: 1e300, y: 0, width: -5, height: 1 },
      attributes: { href: '#buy', onclick: 'steal()', 'data-c4a-cta': 'checkout' },
      inline: { color: 'red', 'bad name': 'x', ['__proto__']: 'y' },
      classes: Array.from({ length: 100 }, (_, index) => `c${index}`),
    })
    expect(node?.text.length).toBeLessThanOrEqual(200)
    expect(node?.rect).toEqual({ x: 100_000, y: 0, width: 0, height: 1 })
    expect(node?.attributes).toEqual({ href: '#buy', 'data-c4a-cta': 'checkout' })
    expect({ ...node?.inline }).toEqual({ color: 'red' })
    expect(node?.classes).toHaveLength(24)
  })
})

// The thumbnail becomes an <img> in the host: the page can forge the answer and send another file type.
test('a thumbnail only passes as a raster image of the expected size', () => {
  const thumbnail = (blob: unknown, width = 400) => {
    const event = sanitizeArtboardEvent({
      [EVENT_KEY]: 'result',
      id: 'c1',
      ok: true,
      thumbnail: { blob, width, height: 3000, pageWidth: 1280, pageHeight: 9600 },
    })
    return event?.type === 'result' ? event.result.thumbnail : undefined
  }
  const webp = new Blob(['x'], { type: 'image/webp' })
  expect(thumbnail(webp)).toMatchObject({ width: 400, height: 3000, pageHeight: 9600 })
  // The page's whole height passes when it is at least the part covered (a crop to report).
  const full = (fullHeight: unknown) => {
    const event = sanitizeArtboardEvent({
      [EVENT_KEY]: 'result',
      id: 'c2',
      ok: true,
      thumbnail: {
        blob: webp,
        width: 400,
        height: 3000,
        pageWidth: 1280,
        pageHeight: 9600,
        fullHeight,
      },
    })
    return event?.type === 'result' ? event.result.thumbnail?.fullHeight : 'refused'
  }
  expect(full(14_000)).toBe(14_000)
  expect(full(100)).toBeUndefined()
  expect(full('tall')).toBeUndefined()
  expect(thumbnail(new Blob(['<svg/>'], { type: 'image/svg+xml' }))).toBeUndefined()
  expect(thumbnail(new Blob(['<p>'], { type: 'text/html' }))).toBeUndefined()
  expect(thumbnail('data:image/webp;base64,eA==')).toBeUndefined()
  expect(thumbnail(webp, 0)).toBeUndefined()
})

// The export snapshot's body and CSS go into an SVG the host draws: the page can forge it, so its
// shape, sizes and the attributes that land inside a tag are checked.
test('an export snapshot passes only with its shape and safe root attributes', () => {
  const valid = {
    width: 1280,
    height: 900,
    viewportHeight: 900,
    css: [{ text: 'p{}' }, { href: 'https://fonts.example/a.css' }, { href: 'javascript:x' }],
    body: '<body xmlns="http://www.w3.org/1999/xhtml"><p>Hi</p></body>',
    rootAttributes: ' lang="en"',
    rootClass: 'c4a-thumb-root',
    rootMarker: 'c4a-thumb-root',
    background: '#fff',
    text: 'Hi',
  }
  const result = (snapshot: unknown) => {
    const event = sanitizeArtboardEvent({
      [EVENT_KEY]: 'result',
      id: 'c1',
      ok: true,
      exportSnapshot: snapshot,
    })
    return event?.type === 'result' ? event.result : undefined
  }
  expect(result(valid)?.exportSnapshot?.css).toEqual([
    { text: 'p{}' },
    { href: 'https://fonts.example/a.css' },
  ])
  expect(result({ ...valid, rootAttributes: ' a="x"><script>' })).toMatchObject({ ok: false })
  expect(result({ ...valid, rootClass: 'a" onload="x' })).toMatchObject({ ok: false })
  expect(result({ ...valid, body: '<div>' })).toMatchObject({ ok: false })
  expect(result({ ...valid, width: 0 })).toMatchObject({ ok: false })
  expect(result({ ...valid, rect: { x: 0, y: 0, width: 0, height: 5 } })).toMatchObject({
    ok: false,
  })
})

// A host page in a sandbox without `allow-same-origin` (chat clients serve MCP Apps so) has the
// origin "null", which `postMessage` refuses as a target: the bridge would throw on every event
// and the editor would go silent. It posts with "*" instead, still to its parent only.
describe('artboard bridge in an opaque host', () => {
  test('posts to "*" when the host origin is "null", and to the origin otherwise', async () => {
    expect(bridgeTargetOrigin('null')).toBe('*')
    expect(bridgeTargetOrigin('')).toBe('*')
    expect(bridgeTargetOrigin('https://a.example')).toBe('https://a.example')
    const targets: string[] = []
    const post = window.postMessage.bind(window)
    const spy = vi
      .spyOn(window, 'postMessage')
      .mockImplementation((message: unknown, target?: unknown) => {
        targets.push(String(target))
        // As a browser does: "null" is not an origin one can post to.
        if (target === 'null') throw new DOMException('Invalid target origin', 'SyntaxError')
        post(message, target as string)
      })
    onTestFinished(() => spy.mockRestore())
    const send = loadBridge(PAGE, { origin: 'null' })
    const result = await send({ type: 'serialize' })
    expect(result.ok).toBe(true)
    // Bridges loaded by earlier tests still listen in this window and answer too, to their own
    // origin: what matters is that this one posts to "*" and nothing posts to "null".
    expect(targets).toContain('*')
    expect(targets).not.toContain('null')
  })
})

// The design check asks the page which corners do not share a center with the box around them.
// jsdom lays nothing out: each element gets its box from `data-box` (x, y, width, height).
describe('corners', () => {
  const measure = async (body: string) => {
    const send = loadBridge(`<!DOCTYPE html><html><body>${body}</body></html>`)
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const [x = 0, y = 0, width = 0, height = 0] = (this.getAttribute('data-box') ?? '')
        .split(' ')
        .map(Number)
      return new DOMRect(x, y, width, height)
    })
    onTestFinished(() => spy.mockRestore())
    const result = await send({ type: 'corners' })
    expect(result.ok).toBe(true)
    return result.corners
  }
  const box = (rect: string, radius: string, children = '', style = '') =>
    `<div data-box="${rect}" style="background:#eee;border-radius:${radius};${style}">${children}</div>`

  test('finds a box with the same radius as the one around it, once, by its path', async () => {
    expect(
      await measure(
        `<main>${box('0 0 200 200', '16px', `<section>${box('8 8 184 184', '16px')}</section>`)}</main>`,
      ),
    ).toEqual([{ path: '0.0.0.0', outer: 16, distance: 8, inner: 16 }])
    // Opaque black is a color, not a clear one.
    expect(
      await measure(
        box('0 0 200 200', '16px', box('8 8 184 184', '16px', '', 'background:rgb(0, 0, 0)')),
      ),
    ).toHaveLength(1)
  })

  test('leaves alone what follows the corner, is far from it, is a pill or is clipped', async () => {
    expect(await measure(box('0 0 200 200', '16px', box('8 8 184 184', '8px')))).toEqual([])
    expect(await measure(box('0 0 200 200', '16px', box('24 24 100 100', '16px')))).toEqual([])
    expect(await measure(box('0 0 200 200', '16px', box('8 8 80 24', '999px')))).toEqual([])
    expect(
      await measure(box('0 0 200 200', '16px', box('0 0 200 80', '0px'), 'overflow:hidden')),
    ).toEqual([])
  })
})
