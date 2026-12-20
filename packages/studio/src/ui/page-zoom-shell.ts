// The page zoom shell. Some hosts zoom the whole page that shows the Studio on Cmd/Ctrl + = / -,
// a ctrl wheel or a pinch (an app that embeds the page in its own browser engine and takes those
// keys before the page does), and keep that zoom per site. The page cannot stop it, so it undoes
// it: the top document is a shell that holds the Studio in an iframe sized `100vw * zoom` with CSS
// `zoom: 1 / zoom`. Chromium passes an iframe's CSS zoom on to its document, so inside it
// `devicePixelRatio`, `innerWidth`, pointer coordinates, element rects and style px agree as at
// 100%. (CSS `zoom` on <html> or a `transform: scale` wrapper do not: Chromium 128+ keeps
// `clientX` and `getBoundingClientRect()` in viewport px there while style px shrink, so popovers,
// drags and overlays would land off.) Each page zoom step goes to the Studio, which zooms the
// canvas by the same ratio (page-zoom-input.ts).
//
// The shell only watches `devicePixelRatio`: it never asks which host it runs in. At 100% the
// frame fills the page and the Studio behaves as without the shell.

import {
  changeOf,
  guessBase,
  type PageZoomBase,
  type PageZoomSample,
  type PageZoomStep,
  stepOf,
  zoomOf,
} from './page-zoom-levels.js'
import { createPageZoomRelay, type PageZoomRelay } from './page-zoom-relay.js'

/** The `name` of the shell's frame: how the Studio's document knows it runs in the shell. */
export const PAGE_ZOOM_FRAME_NAME = 'c4a-page-zoom'

/** The shell's messages to and from its frame carry this key (never JSON-RPC). */
export const PAGE_ZOOM_MESSAGE_KEY = 'c4aPageZoom'

/** Whether this document is the Studio inside a page zoom shell's frame. */
export function isPageZoomFrame(win: Window = window): boolean {
  try {
    return win.name === PAGE_ZOOM_FRAME_NAME && win.parent !== win
  } catch {
    return false
  }
}

/**
 * This document as HTML, for the shell's frame as `srcdoc` (a page that is one inline file, such
 * as an MCP App View, has no address to load again). Call it before the page changes its DOM.
 */
export function pageZoomSrcdoc(doc: Document = document): string {
  return `<!doctype html>${doc.documentElement.outerHTML}`
}

/** Where the shell keeps the base it found, for a page that starts zoomed next time. */
export type PageZoomStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export type PageZoomState = {
  /** The page zoom the shell undoes (1 = 100%). */
  zoom: number
  /** `devicePixelRatio` at 100%. */
  base: number
  /** Where the base came from. */
  source: PageZoomBase['source']
}

export type PageZoomShellOptions = {
  /** The Studio's address for the frame. Give `src` or `srcdoc`. */
  src?: string
  /** The Studio's document for the frame (`pageZoomSrcdoc()`), for a page with no address. */
  srcdoc?: string
  /** Where the frame goes. Default `document.body`. */
  container?: HTMLElement
  /**
   * Relays MCP Apps messages (JSON-RPC over `postMessage`) between the shell's parent (the host)
   * and the frame, with sizes in the right px: for an MCP App View. Default `false`.
   */
  relay?: boolean
  /** The host window the relay talks to. Default `window.parent`. */
  hostWindow?: Window
  /**
   * Keeps the base between visits. Default `localStorage` when the page may use it; `null` keeps
   * nothing (a sandbox without storage works the same, it only guesses the base each time).
   */
  storage?: PageZoomStorage | null
  /** The storage key. Default `c4aPageZoomBase`. */
  storageKey?: string
  /** Focuses the Studio when the frame loads (a page that is a whole panel). Default `false`. */
  focus?: boolean
  /** The frame's title. Default "canvas4agents Studio". */
  title?: string
  /** The frame's `allow`. Default `clipboard-read; clipboard-write; fullscreen`. */
  allow?: string
  /** Each page zoom step, after the Studio got it. */
  onStep?: (step: PageZoomStep) => void
  /** The zoom or its base changed. */
  onChange?: (state: PageZoomState) => void
  /**
   * The Studio did not start in the frame (no `startPageZoomInput` there a moment after it
   * loaded, such as a policy that blocks the frame's scripts): the frame is gone, start the
   * Studio in this document instead.
   */
  onFail?: () => void
  /** How long after the frame loads the shell waits for the Studio, in ms. Default 3000. */
  failAfter?: number
}

export type PageZoomShell = {
  /** The Studio's frame. */
  readonly frame: HTMLIFrameElement
  /** The page zoom now. */
  state(): PageZoomState
  /**
   * The host's width for the page in screen points (DIP), when the host knows it: the base from
   * it is exact (the page may have started zoomed).
   */
  calibrate(width: number): void
  /** Removes the frame and stops watching. */
  dispose(): void
}

function defaultStorage(): PageZoomStorage | null {
  try {
    const storage = window.localStorage
    // A sandbox may give the object and throw on use.
    storage.getItem('c4aPageZoomBase')
    return storage
  } catch {
    return null
  }
}

function readBase(storage: PageZoomStorage | null, key: string): number | undefined {
  try {
    const value = Number(storage?.getItem(key))
    return value > 0 ? value : undefined
  } catch {
    return undefined
  }
}

function writeBase(storage: PageZoomStorage | null, key: string, base: number) {
  try {
    storage?.setItem(key, String(base))
  } catch {}
}

function sample(): PageZoomSample {
  return { dpr: window.devicePixelRatio || 1, innerWidth: window.innerWidth }
}

/** The shell's message to the frame (through the frame's port). */
export type PageZoomFrameMessage =
  | { type: 'step'; step: PageZoomStep }
  | { type: 'zoom'; zoom: number }

/**
 * Makes this document the page zoom shell: the Studio loads in a frame (`src` or `srcdoc`) that
 * stays at 100% whatever the page zoom, and the canvas zooms instead. The document in the frame
 * calls `startPageZoomInput()` (and mounts the Studio); `isPageZoomFrame()` tells the two apart.
 */
export function startPageZoomShell(options: PageZoomShellOptions): PageZoomShell {
  const storage = options.storage === undefined ? defaultStorage() : options.storage
  const key = options.storageKey ?? 'c4aPageZoomBase'
  const hostWindow = options.hostWindow ?? window.parent
  const frame = document.createElement('iframe')
  frame.name = PAGE_ZOOM_FRAME_NAME
  frame.title = options.title ?? 'canvas4agents Studio'
  frame.setAttribute('allow', options.allow ?? 'clipboard-read; clipboard-write; fullscreen')
  frame.style.cssText =
    'position:fixed;top:0;left:0;margin:0;padding:0;border:0;display:block;background:transparent'
  document.documentElement.style.overflow = 'hidden'

  const first = sample()
  const isTop = (() => {
    try {
      return window.top === window
    } catch {
      return false
    }
  })()
  const guess = guessBase({
    dpr: first.dpr,
    stored: readBase(storage, key),
    // In a frame `outerWidth` is the browser window's, not this page's: no hint.
    ...(isTop && window.outerWidth > 0
      ? { outerRatio: window.outerWidth / window.innerWidth }
      : {}),
    mac: /Mac/.test(navigator.platform),
  })
  if (guess.source === 'outer') writeBase(storage, key, guess.base)

  let current: PageZoomState = { zoom: 1, base: guess.base, source: guess.source }
  let last = first
  let port: MessagePort | undefined
  let relay: PageZoomRelay | undefined
  let disposed = false
  const cleanups: (() => void)[] = []

  const toFrame = (message: PageZoomFrameMessage) => port?.postMessage(message)

  const apply = (zoom: number, base: number, source: PageZoomState['source']) => {
    const changed = zoom !== current.zoom
    current = { zoom, base, source }
    frame.style.width = `${100 * zoom}vw`
    frame.style.height = `${100 * zoom}vh`
    frame.style.setProperty('zoom', String(1 / zoom))
    if (changed) {
      toFrame({ type: 'zoom', zoom })
      relay?.zoomChanged()
    }
    options.onChange?.(current)
  }
  current = { ...current, zoom: zoomOf(first.dpr, guess.base) }
  apply(current.zoom, guess.base, guess.source)

  const check = () => {
    if (disposed) return
    const now = sample()
    const change = changeOf(last, now)
    last = now
    if (change === 'screen') {
      // Another screen: the base moves with the ratio, the page zoom stays.
      const base = now.dpr / current.zoom
      if (current.source !== 'screen') writeBase(storage, key, base)
      apply(current.zoom, base, current.source)
    } else if (change === 'zoom') {
      const zoom = zoomOf(now.dpr, current.base)
      const step = stepOf(current.zoom, zoom)
      apply(zoom, current.base, current.source)
      if (step) {
        toFrame({ type: 'step', step })
        options.onStep?.(step)
      }
    }
  }

  // `devicePixelRatio` has no change event: a resolution query that matches only the current
  // value does, and is made again for the new value.
  const watchResolution = () => {
    if (disposed || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    const changed = () => {
      query.removeEventListener('change', changed)
      check()
      watchResolution()
    }
    query.addEventListener('change', changed)
    cleanups.push(() => query.removeEventListener('change', changed))
  }
  watchResolution()
  const listen = (target: EventTarget | null | undefined, type: string, fn: EventListener) => {
    target?.addEventListener(type, fn)
    cleanups.push(() => target?.removeEventListener(type, fn))
  }
  listen(window, 'resize', check)
  listen(window.visualViewport, 'resize', check)
  listen(window, 'focus', () => frame.contentWindow?.focus())

  if (options.relay && hostWindow && hostWindow !== window) {
    relay = createPageZoomRelay({
      toHost: (message) => hostWindow.postMessage(message, '*'),
      toFrame: (message) => frame.contentWindow?.postMessage(message, '*'),
      zoom: () => current.zoom,
    })
  }

  let connected = false
  let failTimer: ReturnType<typeof setTimeout> | undefined
  listen(window, 'message', (event) => {
    const { data, source, ports } = event as MessageEvent
    if (source === frame.contentWindow && source) {
      const control = data && typeof data === 'object' ? (data as Record<string, unknown>) : null
      if (control?.[PAGE_ZOOM_MESSAGE_KEY] === 'connect' && ports[0]) {
        port?.close()
        port = ports[0]
        port.onmessage = (message) => {
          const value = message.data as { type?: unknown; value?: unknown } | undefined
          if (value?.type === 'color-scheme' && typeof value.value === 'string') {
            // A frame whose color scheme differs from its element's gets an opaque backdrop.
            frame.style.colorScheme = value.value
          } else if (value?.type === 'background' && typeof value.value === 'string') {
            document.documentElement.style.backgroundColor = value.value
          }
        }
        connected = true
        clearTimeout(failTimer)
        toFrame({ type: 'zoom', zoom: current.zoom })
        relay?.frameReady()
        return
      }
      if (relay?.fromFrame(data)) relay.frameReady()
      return
    }
    if (relay && source === hostWindow) relay.fromHost(data)
  })

  listen(frame, 'load', () => {
    if (options.focus) frame.contentWindow?.focus()
    if (!options.onFail || connected) return
    clearTimeout(failTimer)
    failTimer = setTimeout(() => {
      if (connected || disposed) return
      shell.dispose()
      options.onFail?.()
    }, options.failAfter ?? 3000)
  })

  if (options.srcdoc !== undefined) frame.srcdoc = options.srcdoc
  else if (options.src !== undefined) frame.src = options.src
  ;(options.container ?? document.body).append(frame)

  const shell: PageZoomShell = {
    frame,
    state: () => current,
    calibrate(width) {
      if (disposed) return
      const now = sample()
      const found = guessBase({
        dpr: now.dpr,
        panel: { width, innerWidth: now.innerWidth },
        mac: false,
      })
      if (found.source !== 'panel') return
      writeBase(storage, key, found.base)
      last = now
      apply(zoomOf(now.dpr, found.base), found.base, 'panel')
    },
    dispose() {
      if (disposed) return
      disposed = true
      clearTimeout(failTimer)
      for (const cleanup of cleanups) cleanup()
      port?.close()
      frame.remove()
      document.documentElement.style.removeProperty('overflow')
    },
  }
  return shell
}
