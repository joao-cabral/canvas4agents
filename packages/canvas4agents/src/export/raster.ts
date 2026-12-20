// Drawing an export SVG into pixels, in the browser: the SVG becomes an image (which runs no
// script and loads nothing), drawn band by band on a small canvas and encoded as PNG as it goes,
// so a tall page at 2x never needs a canvas of its full size.
import { encodePng } from './png.js'
import type { InlinedExport } from './svg.js'

/** Widest image a canvas draws in every browser. */
export const MAX_RASTER_WIDTH = 16_384
/** Pixels per band: a canvas of this area is safe everywhere (iOS Safari caps at 16.7 M). */
const BAND_PIXELS = 8_000_000

export type RasterOptions = {
  /** Pixels per CSS px. Default 2. */
  scale?: number
  /** Keep transparency (an element on a transparent background). Default: opaque, white below. */
  alpha?: boolean
}

export type RasterImage = {
  png: Uint8Array
  /** Size in pixels. */
  width: number
  height: number
  /** Size in CSS px (the page or the element). */
  cssWidth: number
  cssHeight: number
}

/** Loads the SVG as an image. */
export function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'sync'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The browser could not draw the page as an image.'))
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

const nextFrame = () =>
  new Promise<void>((resolve) =>
    typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(() => resolve())
      : setTimeout(resolve, 16),
  )

/** The PNG of an export SVG at `scale`. */
export async function rasterize(
  exported: Pick<InlinedExport, 'svg' | 'width' | 'height'>,
  options: RasterOptions = {},
): Promise<RasterImage> {
  const requested = options.scale ?? 2
  // A very wide artboard at 2x would pass the widest canvas: the scale shrinks to fit.
  const scale = Math.min(requested, MAX_RASTER_WIDTH / exported.width)
  const width = Math.max(1, Math.round(exported.width * scale))
  const height = Math.max(1, Math.round(exported.height * scale))
  const image = await loadSvgImage(exported.svg)
  // Web fonts given as data: URLs are ready when the image loads; a frame more lets a slow
  // browser finish decoding.
  await image.decode?.().catch(() => undefined)
  await nextFrame()
  const bandHeight = Math.max(1, Math.min(height, Math.floor(BAND_PIXELS / width)))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = bandHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('The browser has no 2D canvas.')
  async function* bands() {
    for (let top = 0; top < height; top += bandHeight) {
      const rows = Math.min(bandHeight, height - top)
      context?.setTransform(1, 0, 0, 1, 0, 0)
      context?.clearRect(0, 0, width, bandHeight)
      if (!options.alpha) {
        ;(context as CanvasRenderingContext2D).fillStyle = '#ffffff'
        context?.fillRect(0, 0, width, bandHeight)
      }
      context?.setTransform(width / exported.width, 0, 0, height / exported.height, 0, -top)
      context?.drawImage(image, 0, 0, exported.width, exported.height)
      let pixels: Uint8ClampedArray
      try {
        pixels = (context as CanvasRenderingContext2D).getImageData(0, 0, width, rows).data
      } catch {
        throw new Error(
          'This browser does not let a page drawn as an image be read back (try Chrome, Edge or Firefox).',
        )
      }
      yield pixels
    }
  }
  try {
    const png = await encodePng({ width, height, alpha: options.alpha === true, bands: bands() })
    return { png, width, height, cssWidth: exported.width, cssHeight: exported.height }
  } finally {
    canvas.width = 0
    canvas.height = 0
    image.removeAttribute('src')
  }
}
