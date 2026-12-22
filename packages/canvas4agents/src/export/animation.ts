// Exports that keep the movement, in the browser. GIF, WebP and MP4 are drawn frame by frame: the
// page is copied as it is at each time (the bridge moves its animations there), made one SVG as
// for a PNG, and drawn on a canvas, so no frame is late or dropped. The animated SVG keeps the CSS
// animations themselves. Only CSS and Web Animations API animations can be moved in time.
import type { ArtboardChannel } from '../channel.js'
import type { ArtboardMotion } from '../protocol.js'
import { type ExportFrameOptions, withArtboardFrame } from './frame.js'
import { changedBox, GifWriter, gifPalette, pixelWords } from './gif.js'
import { createMp4, type Mp4Video } from './mp4.js'
import { loadSvgImage } from './raster.js'
import {
  type ExportFetch,
  type ExportRect,
  type ExportSnapshot,
  fetchResource,
  type InlinedExport,
  inlineSnapshot,
} from './svg.js'
import { createAnimatedWebp, type WebpFrame } from './webp.js'

export type AnimatedFormat = 'gif' | 'webp' | 'mp4'

export type AnimationOptions = ExportFrameOptions & {
  /** Pixels per CSS px, lowered for a large page. Default 2. */
  scale?: number
  fetch?: ExportFetch
  /** Called as frames are drawn. */
  onFrame?: (done: number, total: number) => void
}

export type AnimationImage = {
  data: Uint8Array
  width: number
  height: number
  cssWidth: number
  cssHeight: number
  /** In ms. */
  duration: number
  missing: string[]
}

const FPS: Record<AnimatedFormat, number> = { gif: 25, webp: 30, mp4: 30 }
/** Most pixels per frame. GIF grows fast; MP4's is Full HD, what every player takes. */
const MAX_PIXELS: Record<AnimatedFormat, number> = {
  gif: 1_200_000,
  webp: 2_000_000,
  mp4: 1920 * 1080,
}
const MAX_SIDE = 1920
/** Longest export; a longer animation is cut. */
const MAX_MS = 15_000
/** How long the finished state stays before the image starts over. */
const HOLD_MS = 1200
const PALETTE_SAMPLES = 8

/**
 * When to draw: `from` to `to` ms, then the last frame for `hold` ms. Endless animations alone are
 * one full turn, so the image loops with no jump; with others that end, they turn on while the
 * finished state shows, for one full turn at least.
 */
export function animationSpan(motion: ArtboardMotion): { from: number; to: number; hold: number } {
  const { end, loop, loopStart } = motion
  if (end <= 0) return { from: loopStart, to: loopStart + Math.min(loop, MAX_MS), hold: 0 }
  const to = Math.min(loop ? Math.max(end + HOLD_MS, loopStart + loop) : end, MAX_MS)
  return { from: 0, to, hold: loop ? 0 : HOLD_MS }
}

async function readMotion(channel: ArtboardChannel): Promise<ArtboardMotion> {
  const { motion } = await channel.send({ type: 'motion' })
  if (!motion || (motion.end <= 0 && motion.loop <= 0)) {
    throw new Error(
      'It has no animation to export. Only CSS animations and element.animate() that run when the page loads can be exported, not hovers or what a script draws. Export it as PNG or HTML instead.',
    )
  }
  return motion
}

type SnapshotCommand = { path?: string; transparent?: boolean; time?: number; animated?: boolean }

async function snapshotAt(
  channel: ArtboardChannel,
  command: SnapshotCommand,
): Promise<ExportSnapshot> {
  const result = await channel.send({ type: 'exportSnapshot', ...command })
  if (result.ok && result.exportSnapshot) return result.exportSnapshot
  throw new Error(
    result.error === 'not_found'
      ? 'The element is not on the page any more.'
      : `The page could not be copied (${result.error ?? 'no answer'}).`,
  )
}

/** The element's box, or undefined while it has no size (it may grow from nothing). */
async function boxAt(channel: ArtboardChannel, path: string | undefined, time: number) {
  const result = await channel.send({
    type: 'exportSnapshot',
    time,
    ...(path !== undefined ? { path } : {}),
  })
  if (result.ok && result.exportSnapshot) return result.exportSnapshot
  if (result.error === 'empty') return undefined
  throw new Error(`The page could not be copied (${result.error ?? 'no answer'}).`)
}

/** The place every frame shows: what the element (or the page) covers while it moves. */
async function stage(
  channel: ArtboardChannel,
  path: string | undefined,
  span: { from: number; to: number },
): Promise<{ height: number; rect?: ExportRect }> {
  let height = 1
  let area: { left: number; top: number; right: number; bottom: number } | undefined
  const steps = 16
  for (let step = 0; step <= steps; step++) {
    const time = span.from + ((span.to - span.from) * step) / steps
    const snapshot = await boxAt(channel, path, time)
    if (!snapshot) continue
    height = Math.max(height, snapshot.height)
    const { rect } = snapshot
    if (!rect) continue
    area = {
      left: Math.min(area?.left ?? rect.x, rect.x),
      top: Math.min(area?.top ?? rect.y, rect.y),
      right: Math.max(area?.right ?? 0, rect.x + rect.width),
      bottom: Math.max(area?.bottom ?? 0, rect.y + rect.height),
    }
  }
  if (path && !area) throw new Error('The element has no size on the page.')
  return area
    ? {
        height,
        rect: {
          x: area.left,
          y: area.top,
          width: area.right - area.left,
          height: area.bottom - area.top,
        },
      }
    : { height }
}

/** One download per address, however many frames use it. */
function cachedFetch(load: ExportFetch): ExportFetch {
  const cache = new Map<string, ReturnType<ExportFetch>>()
  return (url) => {
    let pending = cache.get(url)
    if (!pending) {
      pending = load(url)
      cache.set(url, pending)
    }
    return pending
  }
}

/** The artboard (or element) as an SVG whose CSS animations play. */
export async function exportAnimatedSvg(options: AnimationOptions): Promise<InlinedExport> {
  return withArtboardFrame(options, async (channel) => {
    const span = animationSpan(await readMotion(channel))
    const place = await stage(channel, options.path, span)
    const snapshot = await snapshotAt(channel, {
      animated: true,
      ...(options.path !== undefined ? { path: options.path } : {}),
      ...(options.transparent ? { transparent: true } : {}),
    })
    return inlineSnapshot(
      { ...snapshot, ...place },
      { animated: true, ...(options.fetch ? { fetch: options.fetch } : {}) },
    )
  })
}

/** The artboard (or element) as an animated GIF or WebP, or an MP4 video. */
export async function exportAnimation(
  format: AnimatedFormat,
  options: AnimationOptions,
): Promise<AnimationImage> {
  return withArtboardFrame(options, async (channel) => {
    const { from, to, hold } = animationSpan(await readMotion(channel))
    const place = await stage(channel, options.path, { from, to })
    const fps = FPS[format]
    const step = 1000 / fps
    const count = Math.max(1, Math.round((to - from) / step))
    // Without a hold the last frame is the one before the first, for a loop with no pause.
    const times = Array.from({ length: hold ? count + 1 : count }, (_, index) =>
      Math.min(to, from + index * step),
    )
    const load = cachedFetch(options.fetch ?? fetchResource)
    const missing = new Set<string>()
    const transparent = options.transparent === true && format === 'webp'

    const cssWidth = place.rect?.width ?? options.width
    const cssHeight = place.rect?.height ?? place.height
    const scale = Math.min(
      options.scale ?? 2,
      MAX_SIDE / Math.max(cssWidth, cssHeight),
      Math.sqrt(MAX_PIXELS[format] / (cssWidth * cssHeight)),
    )
    // H.264 takes even sizes only, and an animated WebP places frames on even pixels.
    const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)
    const width = even(cssWidth * scale)
    const height = even(cssHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('The browser has no 2D canvas.')

    const total = times.length + (format === 'gif' ? PALETTE_SAMPLES : 0)
    let drawn = 0
    const draw = async (time: number) => {
      const snapshot = await snapshotAt(channel, {
        time,
        ...(transparent ? { transparent } : {}),
      })
      const inlined = await inlineSnapshot({ ...snapshot, ...place }, { fetch: load })
      for (const url of inlined.missing) missing.add(url)
      const image = await loadSvgImage(inlined.svg)
      await image.decode?.().catch(() => undefined)
      context.clearRect(0, 0, width, height)
      if (!transparent) {
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, width, height)
      }
      context.drawImage(image, 0, 0, width, height)
      image.removeAttribute('src')
      options.onFrame?.(++drawn, total)
    }
    const pixels = () => {
      try {
        return context.getImageData(0, 0, width, height).data
      } catch {
        throw new Error(
          'This browser does not let a page drawn as an image be read back (try Chrome, Edge or Firefox).',
        )
      }
    }
    const lasts = (index: number) => step + (hold && index === times.length - 1 ? hold - step : 0)

    try {
      let data: Uint8Array
      if (format === 'gif') {
        const samples: Uint8ClampedArray[] = []
        for (let index = 0; index < PALETTE_SAMPLES; index++) {
          await draw(from + ((to - from) * index) / (PALETTE_SAMPLES - 1))
          samples.push(pixels())
        }
        const gif = new GifWriter(width, height, gifPalette(samples))
        samples.length = 0
        for (const [index, time] of times.entries()) {
          await draw(time)
          gif.add(pixels(), lasts(index))
        }
        data = gif.finish()
      } else if (format === 'webp') {
        data = await webpOf(canvas, times, draw, pixels, lasts)
      } else {
        data = await mp4Of(canvas, fps, times, draw, Math.round(hold / step))
      }
      return {
        data,
        width,
        height,
        cssWidth,
        cssHeight,
        duration: to - from + hold,
        missing: [...missing],
      }
    } finally {
      canvas.width = 0
      canvas.height = 0
    }
  })
}

async function webpOf(
  canvas: HTMLCanvasElement,
  times: readonly number[],
  draw: (time: number) => Promise<void>,
  pixels: () => Uint8ClampedArray,
  lasts: (index: number) => number,
): Promise<Uint8Array> {
  const { width, height } = canvas
  const part = document.createElement('canvas')
  const frames: WebpFrame[] = []
  let before: Uint32Array | undefined
  let time = 0
  let written = 0
  for (const [index, at] of times.entries()) {
    await draw(at)
    const after = pixelWords(pixels())
    const changed = before ? changedBox(before, after, width) : { x: 0, y: 0, width, height }
    before = after
    time += lasts(index)
    // Whole milliseconds, counted from the start.
    const duration = Math.round(time) - written
    written += duration
    const last = frames.at(-1)
    if (!changed && last) {
      last.duration += duration
      continue
    }
    const box = changed ?? { x: 0, y: 0, width, height }
    const x = box.x & ~1
    const y = box.y & ~1
    part.width = box.x + box.width - x
    part.height = box.y + box.height - y
    part.getContext('2d')?.drawImage(canvas, -x, -y)
    const blob = await new Promise<Blob | null>((resolve) =>
      part.toBlob(resolve, 'image/webp', 0.92),
    )
    if (!blob) throw new Error('The browser could not encode a frame.')
    frames.push({
      webp: new Uint8Array(await blob.arrayBuffer()),
      x,
      y,
      width: part.width,
      height: part.height,
      duration,
    })
  }
  return createAnimatedWebp(width, height, frames)
}

async function mp4Of(
  canvas: HTMLCanvasElement,
  fps: number,
  times: readonly number[],
  draw: (time: number) => Promise<void>,
  holdFrames: number,
): Promise<Uint8Array> {
  const { width, height } = canvas
  const base = {
    width,
    height,
    framerate: fps,
    bitrate: Math.round(Math.min(12e6, Math.max(2e6, width * height * fps * 0.2))),
    avc: { format: 'avc' as const },
  }
  let config: VideoEncoderConfig | undefined
  if (typeof VideoEncoder === 'function') {
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
      const support = await VideoEncoder.isConfigSupported({ ...base, codec }).catch(
        () => undefined,
      )
      if (support?.supported) {
        config = { ...base, codec }
        break
      }
    }
  }
  if (!config) {
    throw new Error('This browser cannot make MP4 videos (try Chrome or Edge, or export a GIF).')
  }
  const samples: { data: Uint8Array; key: boolean; time: number }[] = []
  let description: Uint8Array | undefined
  let color: Mp4Video['color']
  let failed: Error | undefined
  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      const given = metadata?.decoderConfig?.description
      if (given) {
        description = ArrayBuffer.isView(given)
          ? new Uint8Array(given.buffer, given.byteOffset, given.byteLength).slice()
          : new Uint8Array(given as ArrayBuffer).slice()
      }
      color ??= colorOf(metadata?.decoderConfig?.colorSpace)
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      samples.push({ data, key: chunk.type === 'key', time: chunk.timestamp })
    },
    error: (error) => {
      failed = error
    },
  })
  try {
    encoder.configure(config)
    let index = 0
    const add = async () => {
      if (failed) throw failed
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((index * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      })
      encoder.encode(frame, { keyFrame: index % (fps * 2) === 0 })
      frame.close()
      index++
      while (encoder.encodeQueueSize > 8) await new Promise((resolve) => setTimeout(resolve, 5))
    }
    for (const time of times) {
      await draw(time)
      await add()
    }
    for (let extra = 1; extra < holdFrames; extra++) await add()
    await encoder.flush()
    if (failed) throw failed
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
  if (!description || samples.some((s, at) => at > 0 && s.time <= (samples[at - 1]?.time ?? 0))) {
    throw new Error('The browser’s video encoder gave frames this cannot write.')
  }
  return createMp4({ width, height, fps, description, samples, ...(color ? { color } : {}) })
}

/** The codes of the color space the encoder used: without them a player guesses, and tints it. */
function colorOf(space: VideoColorSpaceInit | undefined): Mp4Video['color'] {
  const primaries = { bt709: 1, bt470bg: 5, smpte170m: 6 }[space?.primaries as string]
  const transfer = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }[space?.transfer as string]
  const matrix = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 }[space?.matrix as string]
  if (primaries === undefined || transfer === undefined || matrix === undefined) return undefined
  return { primaries, transfer, matrix, fullRange: space?.fullRange === true }
}
