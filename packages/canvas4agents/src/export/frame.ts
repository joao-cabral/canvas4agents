// The page to export, loaded in a throwaway artboard iframe (same sandbox, CSP and bridge as the
// canvas) at the artboard's width: an export never wakes, selects or moves an artboard on the
// canvas, and works for artboards that sleep as stills.
import { ArtboardChannel } from '../channel.js'
import { type ArtboardBridgeConfig, createArtboardSrcDoc } from '../srcdoc.js'
import type { ExportSnapshot } from './svg.js'

export type ExportFrameOptions = {
  /** The artboard's HTML (settled: an open text edit closed). */
  html: string
  /** Page width in px (the artboard's on the screen shown). */
  width: number
  /** The screen height `vh` measures. Default 900. */
  viewportHeight?: number
  /** The canvas's bridge options (CSP, base CSS, kinds…), so the page renders as there. */
  bridge?: Omit<ArtboardBridgeConfig, 'origin' | 'mode' | 'viewportHeight'>
  /** An element (path of child indexes from `<body>`): its box is the export's. */
  path?: string
  /** No page background (and, with `path`, nothing but the element). */
  transparent?: boolean
  /** Gives up after this long. Default 30 s. */
  timeoutMs?: number
}

const MAX_HEIGHT = 20_000

/** Why a page in a throwaway frame failed, by step (so a caller can say where it stopped). */
export class ArtboardFrameError extends Error {
  readonly step: 'load' | 'render'
  constructor(step: 'load' | 'render', message: string) {
    super(message)
    this.name = 'ArtboardFrameError'
    this.step = step
  }
}

/**
 * Loads the page in a hidden artboard iframe (on screen, invisible), lets its height settle (web
 * fonts, images) and runs `use` with its bridge; the frame goes away after.
 */
export async function withArtboardFrame<T>(
  options: ExportFrameOptions,
  use: (channel: ArtboardChannel) => Promise<T>,
): Promise<T> {
  const viewportHeight = options.viewportHeight ?? 900
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.title = 'Export'
  // On screen (Chrome runs no frames in an off-screen cross-origin iframe) but invisible, under
  // everything and out of reach of the pointer.
  Object.assign(frame.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: `${options.width}px`,
    height: `${viewportHeight}px`,
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
    zIndex: '-2147483647',
  })
  let ready: (height: number) => void = () => undefined
  const loaded = new Promise<number>((resolve) => {
    ready = resolve
  })
  let lastSize = 0
  const channel = new ArtboardChannel(frame, {
    thumbnailTimeoutMs: options.timeoutMs ?? 30_000,
    onEvent: (event) => {
      if (event.type === 'ready' || event.type === 'size') {
        lastSize = Date.now()
        // The iframe as tall as the page: nothing is below the fold, so lazy images load too.
        frame.style.height = `${Math.max(viewportHeight, Math.min(MAX_HEIGHT, event.height))}px`
        if (event.type === 'ready') ready(event.height)
      }
    },
  })
  frame.srcdoc = createArtboardSrcDoc(options.html, {
    ...options.bridge,
    origin: window.location.origin,
    mode: 'canvas',
    viewportHeight,
  })
  document.body.appendChild(frame)
  const deadline = options.timeoutMs ?? 30_000
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      loaded,
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new ArtboardFrameError(
                'load',
                `The page did not load in time: its frame did not report ready in ${Math.round(deadline / 1000)} s.`,
              ),
            ),
          deadline,
        )
      }),
    ])
    // Let the height settle (web fonts, images that change the layout) before copying.
    for (let waited = 0; waited < 3000 && Date.now() - lastSize < 300; waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return await use(channel)
  } finally {
    clearTimeout(timer)
    channel.dispose()
    frame.remove()
  }
}

/** Loads the page in a hidden artboard iframe and asks its bridge for an export snapshot. */
export async function captureExportSnapshot(options: ExportFrameOptions): Promise<ExportSnapshot> {
  return withArtboardFrame(options, async (channel) => {
    const result = await channel.send({
      type: 'exportSnapshot',
      ...(options.path !== undefined ? { path: options.path } : {}),
      ...(options.transparent ? { transparent: true } : {}),
    })
    if (!result.ok || !result.exportSnapshot) {
      throw new Error(
        result.error === 'not_found'
          ? 'The element is not on the page any more.'
          : result.error === 'empty'
            ? 'The element has no size on the page.'
            : `The page could not be copied (${result.error ?? 'no answer'}).`,
      )
    }
    return result.exportSnapshot
  })
}
