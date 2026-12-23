import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mountStudio } from './mount.js'
import { onPageZoomStep, refreshFrameZoom } from './page-zoom-input.js'
import {
  isPageZoomFrame,
  PAGE_ZOOM_FRAME_NAME,
  type PageZoomShell,
  pageZoomSrcdoc,
  startPageZoomShell,
} from './page-zoom-shell.js'

// The shell keeps the Studio at 100% whatever the host's page zoom: its frame must be sized and
// zoomed back by the measured zoom, a zoom step must reach the Studio, the App's messages must
// pass both ways, and with no storage (an MCP Apps sandbox) nothing may break.

let shell: PageZoomShell | undefined

function setScreen(dpr: number, innerWidth: number) {
  Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true })
  Object.defineProperty(window, 'innerWidth', { value: innerWidth, configurable: true })
}

function memoryStorage(values: Record<string, string> = {}) {
  return {
    values,
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value
    },
  }
}

function styleOf(frame: HTMLIFrameElement) {
  const text = frame.getAttribute('style') ?? ''
  const read = (name: string) =>
    new RegExp(`(?:^|;)\\s*${name}:\\s*([^;]+)`).exec(text)?.[1]?.trim()
  return { width: read('width'), height: read('height'), zoom: read('zoom') }
}

/** The frame's document connects (as `startPageZoomInput` does), with a port the test reads. */
function connectFrame(frame: HTMLIFrameElement) {
  const channel = new MessageChannel()
  const received: unknown[] = []
  channel.port1.onmessage = (event) => received.push(event.data)
  window.dispatchEvent(
    new MessageEvent('message', {
      data: { c4aPageZoom: 'connect' },
      source: frame.contentWindow,
      ports: [channel.port2],
    }),
  )
  return { received, port: channel.port1 }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 10))

beforeEach(() => setScreen(2, 1000))
afterEach(() => {
  shell?.dispose()
  shell = undefined
  vi.useRealTimers()
})

describe('the frame', () => {
  test('fills the page at 100%', () => {
    shell = startPageZoomShell({ srcdoc: '<p>Studio</p>', storage: null })
    expect(shell.frame.name).toBe(PAGE_ZOOM_FRAME_NAME)
    expect(shell.frame.srcdoc).toBe('<p>Studio</p>')
    expect(shell.frame.parentElement).toBe(document.body)
    expect(styleOf(shell.frame)).toEqual({ width: '100vw', height: '100vh', zoom: '1' })
    expect(shell.state()).toEqual({ zoom: 1, base: 2, source: 'screen' })
  })

  test('is sized by the zoom and zoomed back when the page starts zoomed', () => {
    setScreen(2.5, 800)
    shell = startPageZoomShell({
      src: 'about:blank',
      storage: memoryStorage({ c4aPageZoomBase: '2' }),
    })
    expect(shell.state()).toEqual({ zoom: 1.25, base: 2, source: 'stored' })
    expect(styleOf(shell.frame)).toEqual({ width: '125vw', height: '125vh', zoom: '0.8' })
  })

  test('works without storage, as in a sandbox where localStorage throws', () => {
    const throwing = {
      getItem: () => {
        throw new DOMException('denied', 'SecurityError')
      },
      setItem: () => {
        throw new DOMException('denied', 'SecurityError')
      },
    }
    shell = startPageZoomShell({ srcdoc: '', storage: throwing })
    shell.calibrate(1250)
    expect(shell.state()).toEqual({ zoom: 1.25, base: 1.6, source: 'panel' })
  })

  test("the host's width for the page calibrates the base and is saved", () => {
    const storage = memoryStorage()
    shell = startPageZoomShell({ srcdoc: '', storage })
    // 1100 pt shown in 1000 CSS px: the page is at 110%.
    shell.calibrate(1100)
    expect(shell.state().zoom).toBe(1.1)
    expect(Number(storage.values.c4aPageZoomBase)).toBeCloseTo(2 / 1.1)
    expect(Number(styleOf(shell.frame).zoom)).toBeCloseTo(1 / 1.1, 5)
  })
})

describe('page zoom steps', () => {
  test('a zoom step reaches the frame; another screen does not', async () => {
    const steps: unknown[] = []
    const changes: number[] = []
    shell = startPageZoomShell({
      srcdoc: '',
      storage: null,
      onStep: (step) => steps.push(step),
      onChange: (state) => changes.push(state.zoom),
    })
    const { received } = connectFrame(shell.frame)

    // Cmd + =: devicePixelRatio and innerWidth change together.
    setScreen(2.2, 909)
    window.dispatchEvent(new Event('resize'))
    expect(steps).toEqual([{ kind: 'ratio', ratio: 1.1 }])
    expect(styleOf(shell.frame)).toMatchObject({ width: '110vw', height: '110vh' })
    expect(Number(styleOf(shell.frame).zoom)).toBeCloseTo(1 / 1.1, 5)

    // The window moves to a 1x screen: devicePixelRatio changes alone.
    setScreen(1.1, 909)
    window.dispatchEvent(new Event('resize'))
    expect(steps).toHaveLength(1)
    expect(shell.state()).toMatchObject({ zoom: 1.1, base: 1 })

    // Cmd + 0 from 150%.
    setScreen(1.5, 667)
    window.dispatchEvent(new Event('resize'))
    setScreen(1, 1000)
    window.dispatchEvent(new Event('resize'))
    expect(steps.at(-1)).toEqual({ kind: 'reset' })
    expect(changes.at(-1)).toBe(1)

    await tick()
    expect(received).toContainEqual({ type: 'step', step: { kind: 'ratio', ratio: 1.1 } })
    expect(received).toContainEqual({ type: 'step', step: { kind: 'reset' } })
  })

  test("the frame's document turns steps into events for the Studio", async () => {
    const seen: unknown[] = []
    const off = onPageZoomStep((step) => seen.push(step))
    window.dispatchEvent(new CustomEvent('c4a:page-zoom', { detail: { kind: 'reset' } }))
    off()
    window.dispatchEvent(new CustomEvent('c4a:page-zoom', { detail: { kind: 'reset' } }))
    expect(seen).toEqual([{ kind: 'reset' }])
  })

  // A sandboxed artboard in a process of its own misses the shell's zoom and shows scrollbars
  // unless its zoom changes for a layout; the change must not stay.
  test('the artboards get their zoom again, and keep their styles', () => {
    const root = document.createElement('div')
    root.innerHTML = '<iframe style="width: 800px"></iframe><iframe style="zoom: 0.5"></iframe>'
    const frames = [...root.querySelectorAll('iframe')]
    const zoomOfFrame = (frame: HTMLIFrameElement) => frame.style.getPropertyValue('zoom')
    const laidOut: string[] = []
    for (const frame of frames) {
      vi.spyOn(frame, 'getBoundingClientRect').mockImplementation(() => {
        laidOut.push(zoomOfFrame(frame))
        return new DOMRect()
      })
    }
    refreshFrameZoom(root)
    expect(laidOut).toEqual(['1.001', '1.001'])
    expect(frames.map(zoomOfFrame)).toEqual(['', '0.5'])
    expect(frames[0]?.style.width).toBe('800px')
  })

  test("the frame's color scheme goes on the frame element", async () => {
    shell = startPageZoomShell({ srcdoc: '', storage: null })
    const { port } = connectFrame(shell.frame)
    port.postMessage({ type: 'color-scheme', value: 'light' })
    await tick()
    expect(shell.frame.style.colorScheme).toBe('light')
  })
})

describe('the MCP Apps relay', () => {
  test('passes JSON-RPC both ways, with sizes at the zoom', async () => {
    setScreen(2.5, 800)
    const host = { postMessage: vi.fn() }
    shell = startPageZoomShell({
      srcdoc: '',
      relay: true,
      hostWindow: host as unknown as Window,
      storage: memoryStorage({ c4aPageZoomBase: '2' }),
    })
    const frameWindow = shell.frame.contentWindow as Window
    const toFrame = vi.spyOn(frameWindow, 'postMessage')

    // The host's messages wait for the View.
    const fromHost = (data: unknown) =>
      window.dispatchEvent(new MessageEvent('message', { data, source: host as never }))
    fromHost({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: {} } })
    expect(toFrame).not.toHaveBeenCalled()

    const fromFrame = (data: unknown) =>
      window.dispatchEvent(new MessageEvent('message', { data, source: frameWindow }))
    fromFrame({ jsonrpc: '2.0', id: 1, method: 'ui/initialize', params: {} })
    expect(host.postMessage).toHaveBeenCalledWith(
      { jsonrpc: '2.0', id: 1, method: 'ui/initialize', params: {} },
      '*',
    )
    expect(toFrame).toHaveBeenCalledTimes(1)

    fromHost({
      jsonrpc: '2.0',
      id: 1,
      result: { hostContext: { theme: 'dark', containerDimensions: { height: 400 } } },
    })
    expect(toFrame).toHaveBeenLastCalledWith(
      {
        jsonrpc: '2.0',
        id: 1,
        result: { hostContext: { theme: 'dark', containerDimensions: { height: 500 } } },
      },
      '*',
    )

    fromFrame({
      jsonrpc: '2.0',
      method: 'ui/notifications/size-changed',
      params: { width: 1000, height: 500 },
    })
    expect(host.postMessage).toHaveBeenLastCalledWith(
      {
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { width: 800, height: 400 },
      },
      '*',
    )

    // Messages of anyone else, and the shell's own, are not relayed.
    window.dispatchEvent(new MessageEvent('message', { data: { jsonrpc: '2.0', method: 'x' } }))
    fromFrame({ hello: true })
    expect(host.postMessage).toHaveBeenCalledTimes(2)
  })
})

describe('when the frame does not start', () => {
  test('the shell goes and the page starts the Studio itself', async () => {
    vi.useFakeTimers()
    const onFail = vi.fn()
    shell = startPageZoomShell({ srcdoc: '', storage: null, onFail, failAfter: 100 })
    const frame = shell.frame
    frame.dispatchEvent(new Event('load'))
    vi.advanceTimersByTime(150)
    expect(onFail).toHaveBeenCalledOnce()
    expect(frame.isConnected).toBe(false)
  })

  test('a frame that connects is kept', () => {
    vi.useFakeTimers()
    const onFail = vi.fn()
    shell = startPageZoomShell({ srcdoc: '', storage: null, onFail, failAfter: 100 })
    connectFrame(shell.frame)
    shell.frame.dispatchEvent(new Event('load'))
    vi.advanceTimersByTime(150)
    expect(onFail).not.toHaveBeenCalled()
    expect(shell.frame.isConnected).toBe(true)
  })
})

describe('mountStudio with pageZoom', () => {
  test('makes the top document the shell, loading the same address', () => {
    const root = document.createElement('div')
    document.body.append(root)
    const mounted = mountStudio(root, {
      api: {} as never,
      pageZoom: { storage: null },
    })
    shell = mounted.pageZoom
    expect(shell?.frame.getAttribute('src')).toBe(location.href)
    expect(root.childElementCount).toBe(0)
    root.remove()
  })

  test('the srcdoc is this document', () => {
    expect(pageZoomSrcdoc()).toMatch(/^<!doctype html><html/)
    expect(isPageZoomFrame()).toBe(false)
  })
})
