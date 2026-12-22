// An animated GIF writer fed frame by frame: one palette for the whole animation (made from a few
// sample frames), only the part that changed in each frame, and a pause for frames that repeat.
// Opaque: GIF has no partial transparency, so soft edges need a background anyway.
import { concatBytes } from './deflate.js'

type Pixels = Uint8Array | Uint8ClampedArray

/** Palette index of "same as the frame before". */
const UNCHANGED = 255
const MAX_COLORS = 255
/** Colors that fill the most pixels keep their exact value (flat UI backgrounds, the accent). */
const EXACT_COLORS = 48
/** Browsers slow down a shorter delay to 100 ms. */
const MIN_DELAY_CS = 2

type Bucket = { r: number; g: number; b: number; count: number }

/** Splits the buckets into `size` groups of similar colors (median cut) and averages each. */
function medianCut(buckets: Bucket[], size: number): number[] {
  const boxes = [buckets]
  const spread = (box: Bucket[]) => {
    let best: { channel: 'r' | 'g' | 'b'; range: number } = { channel: 'r', range: -1 }
    for (const channel of ['r', 'g', 'b'] as const) {
      let low = 255
      let high = 0
      for (const bucket of box) {
        low = Math.min(low, bucket[channel])
        high = Math.max(high, bucket[channel])
      }
      if (high - low > best.range) best = { channel, range: high - low }
    }
    return best
  }
  while (boxes.length < size) {
    let widest = -1
    let score = 0
    for (const [index, box] of boxes.entries()) {
      if (box.length < 2) continue
      const weight = box.reduce((sum, bucket) => sum + bucket.count, 0)
      const own = spread(box).range * Math.sqrt(weight)
      if (own > score) {
        score = own
        widest = index
      }
    }
    if (widest < 0) break
    const box = boxes[widest] as Bucket[]
    const { channel } = spread(box)
    box.sort((a, b) => a[channel] - b[channel])
    const half = box.reduce((sum, bucket) => sum + bucket.count, 0) / 2
    let at = 0
    for (let sum = 0; at < box.length - 1 && sum < half; at++) sum += (box[at] as Bucket).count
    at = Math.max(1, at)
    boxes.splice(widest, 1, box.slice(0, at), box.slice(at))
  }
  return boxes.map((box) => {
    let [r, g, b, count] = [0, 0, 0, 0]
    for (const bucket of box) {
      r += bucket.r * bucket.count
      g += bucket.g * bucket.count
      b += bucket.b * bucket.count
      count += bucket.count
    }
    return (Math.round(r / count) << 16) | (Math.round(g / count) << 8) | Math.round(b / count)
  })
}

/** At most 255 colors (0xrrggbb) that stand for the RGBA pixels of the samples. */
export function gifPalette(samples: readonly Pixels[]): number[] {
  const counts = new Map<number, number>()
  for (const pixels of samples) {
    const step = 4 * Math.max(1, Math.floor(pixels.length / 4 / 400_000))
    for (let at = 0; at < pixels.length; at += step) {
      const color =
        ((pixels[at] as number) << 16) |
        ((pixels[at + 1] as number) << 8) |
        (pixels[at + 2] as number)
      counts.set(color, (counts.get(color) ?? 0) + 1)
    }
  }
  if (counts.size <= MAX_COLORS) return [...counts.keys()]
  const ranked = [...counts].sort((a, b) => b[1] - a[1])
  const exact = ranked.slice(0, EXACT_COLORS).map(([color]) => color)
  const buckets = new Map<number, Bucket>()
  for (const [color, count] of ranked.slice(EXACT_COLORS)) {
    const [r, g, b] = [color >> 16, (color >> 8) & 255, color & 255]
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    const bucket = buckets.get(key)
    if (!bucket) {
      buckets.set(key, { r, g, b, count })
      continue
    }
    const total = bucket.count + count
    bucket.r = (bucket.r * bucket.count + r * count) / total
    bucket.g = (bucket.g * bucket.count + g * count) / total
    bucket.b = (bucket.b * bucket.count + b * count) / total
    bucket.count = total
  }
  return [...exact, ...medianCut([...buckets.values()], MAX_COLORS - EXACT_COLORS)]
}

/** GIF's variable-width LZW, in blocks of at most 255 bytes (8-bit indexes). */
function lzw(indexes: Uint8Array): Uint8Array {
  const clear = 256
  const out: number[] = [8]
  let block: number[] = []
  let bits = 0
  let held = 0
  let width = 9
  let next = clear + 2
  let table = new Map<number, number>()
  const flush = () => {
    if (!block.length) return
    out.push(block.length)
    for (const byte of block) out.push(byte)
    block = []
  }
  const emit = (code: number) => {
    held |= code << bits
    bits += width
    while (bits >= 8) {
      block.push(held & 255)
      held >>>= 8
      bits -= 8
      if (block.length === 255) flush()
    }
  }
  emit(clear)
  let prefix = indexes[0] as number
  for (let at = 1; at < indexes.length; at++) {
    const value = indexes[at] as number
    const key = (prefix << 8) | value
    const known = table.get(key)
    if (known !== undefined) {
      prefix = known
      continue
    }
    emit(prefix)
    if (next < 4096) {
      if (next === 1 << width) width++
      table.set(key, next++)
    } else {
      emit(clear)
      table = new Map()
      next = clear + 2
      width = 9
    }
    prefix = value
  }
  emit(prefix)
  // The decoder adds an entry for the code just read: the end code may already need one more bit.
  if (next === 1 << width && width < 12) width++
  emit(clear + 1)
  if (bits > 0) block.push(held & 255)
  flush()
  out.push(0)
  return Uint8Array.from(out)
}

/** The box where two RGBA images differ, or undefined when they are the same. */
export function changedBox(before: Uint32Array, after: Uint32Array, width: number) {
  const height = after.length / width
  let [left, right, top, bottom] = [width, -1, -1, -1]
  for (let y = 0; y < height; y++) {
    const row = y * width
    let first = 0
    while (first < width && before[row + first] === after[row + first]) first++
    if (first === width) continue
    let last = width - 1
    while (before[row + last] === after[row + last]) last--
    if (top < 0) top = y
    bottom = y
    left = Math.min(left, first)
    right = Math.max(right, last)
  }
  return top < 0
    ? undefined
    : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}

/** A copy of RGBA bytes as one number per pixel. */
export const pixelWords = (pixels: Pixels) => new Uint32Array(Uint8Array.from(pixels).buffer)

export class GifWriter {
  readonly #width: number
  readonly #palette: number[]
  readonly #nearest = new Map<number, number>()
  readonly #parts: Uint8Array[] = []
  #before: Uint32Array | undefined
  #pending:
    | { box: { x: number; y: number; width: number; height: number }; data: Uint8Array }
    | undefined
  /** Time shown so far and at the start of the pending frame, in ms. */
  #time = 0
  #written = 0

  constructor(width: number, height: number, palette: readonly number[]) {
    this.#width = width
    this.#palette = palette.slice(0, MAX_COLORS)
    const size = (value: number) => [value & 255, value >> 8]
    const table = new Uint8Array(256 * 3)
    for (const [index, color] of this.#palette.entries()) {
      table.set([color >> 16, (color >> 8) & 255, color & 255], index * 3)
    }
    this.#parts.push(
      new TextEncoder().encode('GIF89a'),
      Uint8Array.from([...size(width), ...size(height), 0xf7, 0, 0]),
      table,
      // Plays forever.
      Uint8Array.from([0x21, 0xff, 11]),
      new TextEncoder().encode('NETSCAPE2.0'),
      Uint8Array.from([3, 1, 0, 0, 0]),
    )
  }

  #indexOf(color: number): number {
    const known = this.#nearest.get(color)
    if (known !== undefined) return known
    const [r, g, b] = [color >> 16, (color >> 8) & 255, color & 255]
    let best = 0
    let distance = Number.POSITIVE_INFINITY
    for (const [index, entry] of this.#palette.entries()) {
      const dr = r - (entry >> 16)
      const dg = g - ((entry >> 8) & 255)
      const db = b - (entry & 255)
      const own = 3 * dr * dr + 4 * dg * dg + 2 * db * db
      if (own < distance) {
        distance = own
        best = index
      }
    }
    this.#nearest.set(color, best)
    return best
  }

  /** Adds an RGBA frame shown for `duration` ms. */
  add(pixels: Pixels, duration: number): void {
    const after = pixelWords(pixels)
    const before = this.#before
    const box = before
      ? changedBox(before, after, this.#width)
      : { x: 0, y: 0, width: this.#width, height: after.length / this.#width }
    if (box) {
      this.#flush()
      const data = new Uint8Array(box.width * box.height)
      for (let y = 0, out = 0; y < box.height; y++) {
        for (let x = 0; x < box.width; x++, out++) {
          const at = (box.y + y) * this.#width + box.x + x
          data[out] =
            before && before[at] === after[at]
              ? UNCHANGED
              : this.#indexOf(
                  ((pixels[at * 4] as number) << 16) |
                    ((pixels[at * 4 + 1] as number) << 8) |
                    (pixels[at * 4 + 2] as number),
                )
        }
      }
      this.#pending = { box, data }
      this.#before = after
    }
    this.#time += duration
  }

  #flush() {
    if (!this.#pending) return
    const { box, data } = this.#pending
    this.#pending = undefined
    // Counted from the start, so rounding to hundredths does not add up.
    const delay = Math.max(MIN_DELAY_CS, Math.round(this.#time / 10) - this.#written)
    this.#written += delay
    const size = (value: number) => [value & 255, (value >> 8) & 255]
    this.#parts.push(
      Uint8Array.from([0x21, 0xf9, 4, 0x05, ...size(delay), UNCHANGED, 0]),
      Uint8Array.from([0x2c, ...[box.x, box.y, box.width, box.height].flatMap(size), 0]),
      lzw(data),
    )
  }

  finish(): Uint8Array {
    this.#flush()
    return concatBytes([...this.#parts, Uint8Array.from([0x3b])])
  }
}
