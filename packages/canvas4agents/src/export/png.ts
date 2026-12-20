// A PNG encoder fed by bands of RGBA pixels (a tall page is drawn band by band, so no canvas ever
// holds the whole image) and a reader of the PNGs it writes, for the PDF writer. 8 bits per
// channel, no interlacing; RGB when the image is opaque, RGBA when it keeps transparency.
import { concatBytes, deflateStream, inflate } from './deflate.js'
import { crc32 } from './zip.js'

const SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])

/** Pixels of an image, in bands of whole rows from the top: RGBA, 4 bytes per pixel. */
export type PixelBands = {
  width: number
  height: number
  /** Keep the alpha channel (an element on a transparent background). Default: RGB. */
  alpha?: boolean
  bands: AsyncIterable<Uint8Array | Uint8ClampedArray> | Iterable<Uint8Array | Uint8ClampedArray>
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let index = 0; index < 4; index++) out[4 + index] = type.charCodeAt(index)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

function paeth(a: number, b: number, c: number) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/**
 * One filtered row (its filter byte first): the filter of None, Sub, Up and Paeth with the
 * smallest sum of absolute values, the usual heuristic, which suits flat UI colors well.
 */
function filterRow(row: Uint8Array, previous: Uint8Array | undefined, bpp: number): Uint8Array {
  const length = row.length
  let best = new Uint8Array(0)
  let bestScore = Number.POSITIVE_INFINITY
  for (const type of [0, 1, 2, 4]) {
    if (type === 2 && !previous) continue
    const out = new Uint8Array(length + 1)
    out[0] = type
    let score = 0
    for (let index = 0; index < length; index++) {
      const x = row[index] as number
      const a = index >= bpp ? (row[index - bpp] as number) : 0
      const b = previous ? (previous[index] as number) : 0
      const c = previous && index >= bpp ? (previous[index - bpp] as number) : 0
      const value = type === 0 ? x : type === 1 ? x - a : type === 2 ? x - b : x - paeth(a, b, c)
      const byte = value & 0xff
      out[index + 1] = byte
      score += byte < 128 ? byte : 256 - byte
      // A worse candidate is dropped as soon as it is worse (None, first, always finishes).
      if (score >= bestScore) break
    }
    if (score < bestScore) {
      bestScore = score
      best = out
    }
  }
  return best
}

/** PNG of the pixel bands (RGBA in, RGB or RGBA out). */
export async function encodePng(image: PixelBands): Promise<Uint8Array> {
  const { width, height } = image
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`Invalid image size ${width}x${height}.`)
  }
  const alpha = image.alpha === true
  const bpp = alpha ? 4 : 3
  const stream = deflateStream()
  let previous: Uint8Array | undefined
  let rows = 0
  for await (const band of image.bands) {
    const count = Math.floor(band.length / (width * 4))
    for (let y = 0; y < count && rows < height; y++, rows++) {
      const row = new Uint8Array(width * bpp)
      const start = y * width * 4
      for (let x = 0; x < width; x++) {
        const from = start + x * 4
        const to = x * bpp
        row[to] = band[from] as number
        row[to + 1] = band[from + 1] as number
        row[to + 2] = band[from + 2] as number
        if (alpha) row[to + 3] = band[from + 3] as number
      }
      await stream.write(filterRow(row, previous, bpp))
      previous = row
    }
  }
  if (rows < height) {
    // Fewer pixels than announced: the rest stays transparent or white rather than a broken file.
    const blank = new Uint8Array(width * bpp).fill(alpha ? 0 : 255)
    for (; rows < height; rows++) {
      await stream.write(filterRow(blank, previous, bpp))
      previous = blank
    }
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header[8] = 8
  header[9] = alpha ? 6 : 2
  return concatBytes([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', await stream.end()),
    chunk('IEND', new Uint8Array(0)),
  ])
}

export type PngInfo = {
  width: number
  height: number
  bitDepth: number
  /** 0 gray, 2 RGB, 3 palette, 4 gray + alpha, 6 RGBA. */
  colorType: number
  interlace: number
  /** The IDAT chunks joined: the zlib stream of filtered rows. */
  data: Uint8Array
}

/** Reads a PNG's header and image data, without decoding the pixels. */
export function readPng(bytes: Uint8Array): PngInfo {
  if (bytes.length < 33 || !SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    throw new Error('Not a PNG file.')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const data: Uint8Array[] = []
  let info: Omit<PngInfo, 'data'> | undefined
  for (let at = 8; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at)
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (body.length !== length) throw new Error('Truncated PNG file.')
    if (type === 'IHDR') {
      info = {
        width: view.getUint32(at + 8),
        height: view.getUint32(at + 12),
        bitDepth: bytes[at + 16] as number,
        colorType: bytes[at + 17] as number,
        interlace: bytes[at + 20] as number,
      }
    } else if (type === 'IDAT') {
      data.push(body)
    } else if (type === 'IEND') {
      break
    }
    at += 12 + length
  }
  if (!info || !data.length) throw new Error('A PNG file without its header or image data.')
  return { ...info, data: concatBytes(data) }
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 }

/**
 * Decodes an 8-bit, non-interlaced gray, RGB or RGBA PNG to RGBA pixels (what the PDF writer
 * needs when it cannot take the image data as it is).
 */
export async function decodePng(
  bytes: Uint8Array,
): Promise<{ width: number; height: number; pixels: Uint8Array }> {
  const info = readPng(bytes)
  const channels = CHANNELS[info.colorType]
  if (info.bitDepth !== 8 || info.interlace !== 0 || !channels) {
    throw new Error('Only 8-bit, non-interlaced gray, RGB and RGBA PNG images are supported.')
  }
  const { width, height } = info
  const raw = await inflate(info.data)
  const stride = width * channels
  if (raw.length < height * (stride + 1)) throw new Error('Truncated PNG image data.')
  const pixels = new Uint8Array(width * height * 4)
  let previous = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)] as number
    const row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let index = 0; index < stride; index++) {
      const a = index >= channels ? (row[index - channels] as number) : 0
      const b = previous[index] as number
      const c = index >= channels ? (previous[index - channels] as number) : 0
      const x = row[index] as number
      row[index] =
        type === 1
          ? x + a
          : type === 2
            ? x + b
            : type === 3
              ? x + ((a + b) >> 1)
              : type === 4
                ? x + paeth(a, b, c)
                : x
    }
    for (let x = 0; x < width; x++) {
      const from = x * channels
      const to = (y * width + x) * 4
      if (channels <= 2) {
        pixels[to] = pixels[to + 1] = pixels[to + 2] = row[from] as number
        pixels[to + 3] = channels === 2 ? (row[from + 1] as number) : 255
      } else {
        pixels[to] = row[from] as number
        pixels[to + 1] = row[from + 1] as number
        pixels[to + 2] = row[from + 2] as number
        pixels[to + 3] = channels === 4 ? (row[from + 3] as number) : 255
      }
    }
    previous = row
  }
  return { width, height, pixels }
}
