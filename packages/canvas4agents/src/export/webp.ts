// Puts still WebP images (as a canvas encodes them) together as one animated WebP: each frame is
// the image data of a still, with its place and how long it shows. Plays forever.
import { concatBytes } from './deflate.js'

export type WebpFrame = {
  /** A still WebP file. */
  webp: Uint8Array
  /** Its place in the animation; even numbers (the format stores half of them). */
  x: number
  y: number
  width: number
  height: number
  /** How long it shows, in ms. */
  duration: number
}

const fourCC = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

function chunk(name: string, ...data: Uint8Array[]): Uint8Array {
  const body = concatBytes(data)
  const out = new Uint8Array(8 + body.length + (body.length & 1))
  for (let index = 0; index < 4; index++) out[index] = name.charCodeAt(index)
  new DataView(out.buffer).setUint32(4, body.length, true)
  out.set(body, 8)
  return out
}

const u24 = (value: number) => [value & 255, (value >> 8) & 255, (value >> 16) & 255]

/** The image chunks (alpha and pixels) of a still WebP. */
function imageChunks(webp: Uint8Array): Uint8Array {
  if (fourCC(webp, 0) !== 'RIFF' || fourCC(webp, 8) !== 'WEBP') {
    throw new Error('This browser does not write WebP images (try Chrome, Edge or Firefox).')
  }
  const view = new DataView(webp.buffer, webp.byteOffset, webp.byteLength)
  const kept: Uint8Array[] = []
  for (let at = 12; at + 8 <= webp.length; ) {
    const size = view.getUint32(at + 4, true)
    const end = at + 8 + size + (size & 1)
    if (['ALPH', 'VP8 ', 'VP8L'].includes(fourCC(webp, at))) kept.push(webp.subarray(at, end))
    at = end
  }
  return concatBytes(kept)
}

export function createAnimatedWebp(
  width: number,
  height: number,
  frames: readonly WebpFrame[],
): Uint8Array {
  const ANIMATION = 0x02
  const ALPHA = 0x10
  /** The frame replaces what is under it, transparency included. */
  const NO_BLEND = 0x02
  const body = concatBytes([
    new TextEncoder().encode('WEBP'),
    chunk(
      'VP8X',
      Uint8Array.from([ANIMATION | ALPHA, 0, 0, 0, ...u24(width - 1), ...u24(height - 1)]),
    ),
    chunk('ANIM', new Uint8Array(6)),
    ...frames.map((frame) =>
      chunk(
        'ANMF',
        Uint8Array.from([
          ...u24(frame.x / 2),
          ...u24(frame.y / 2),
          ...u24(frame.width - 1),
          ...u24(frame.height - 1),
          ...u24(Math.round(frame.duration)),
          NO_BLEND,
        ]),
        imageChunks(frame.webp),
      ),
    ),
  ])
  const header = new Uint8Array(8)
  header.set(new TextEncoder().encode('RIFF'))
  new DataView(header.buffer).setUint32(4, body.length, true)
  return concatBytes([header, body])
}
