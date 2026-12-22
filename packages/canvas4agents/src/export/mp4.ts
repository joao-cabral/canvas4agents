// A minimal MP4 writer for one H.264 track of frames that all last the same, as the browser's
// VideoEncoder makes them (avc format, in display order). The index goes before the video, so it
// starts playing while it downloads.
import { concatBytes } from './deflate.js'

export type Mp4Video = {
  width: number
  height: number
  fps: number
  /** The encoder's `decoderConfig.description` (an avcC record). */
  description: Uint8Array
  /** ISO 23091-2 codes of the colors, and whether they use the full range. */
  color?: { primaries: number; transfer: number; matrix: number; fullRange: boolean }
  samples: readonly { data: Uint8Array; key: boolean }[]
}

const u16 = (...values: number[]) => values.flatMap((value) => [(value >> 8) & 255, value & 255])
const u32 = (...values: number[]) =>
  values.flatMap((value) => [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ])
const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0))
const zeros = (count: number) => new Array<number>(count).fill(0)

function box(name: string, ...parts: (Uint8Array | number[])[]): Uint8Array {
  const body = concatBytes(parts.map((part) => Uint8Array.from(part)))
  return concatBytes([Uint8Array.from([...u32(body.length + 8), ...ascii(name)]), body])
}

const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)
/** Ticks per frame; the time scale is `fps` times this. */
const TICKS = 512

export function createMp4(video: Mp4Video): Uint8Array {
  const { width, height, fps, description, samples, color } = video
  const scale = fps * TICKS
  const duration = samples.length * TICKS
  const file = box('ftyp', ascii('isom'), u32(0x200), ascii('isomiso2avc1mp41'))
  const keys = samples.flatMap((sample, index) => (sample.key ? [index + 1] : []))
  const moov = (offset: number) =>
    box(
      'moov',
      box(
        'mvhd',
        u32(0, 0, 0, scale, duration, 0x10000),
        u16(0x100, 0),
        zeros(8),
        MATRIX,
        zeros(24),
        u32(2),
      ),
      box(
        'trak',
        box(
          'tkhd',
          u32(3, 0, 0, 1, 0, duration),
          zeros(8),
          u16(0, 0, 0, 0),
          MATRIX,
          u32(width << 16, height << 16),
        ),
        box(
          'mdia',
          box('mdhd', u32(0, 0, 0, scale, duration), u16(0x55c4, 0)),
          box('hdlr', u32(0, 0), ascii('vide'), zeros(12), ascii('VideoHandler'), [0]),
          box(
            'minf',
            box('vmhd', u32(1), zeros(8)),
            box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
            box(
              'stbl',
              box(
                'stsd',
                u32(0, 1),
                box(
                  'avc1',
                  zeros(6),
                  u16(1),
                  zeros(16),
                  u16(width, height),
                  u32(0x480000, 0x480000, 0),
                  u16(1),
                  zeros(32),
                  u16(24, 0xffff),
                  box('avcC', description),
                  color
                    ? box(
                        'colr',
                        ascii('nclx'),
                        u16(color.primaries, color.transfer, color.matrix),
                        [color.fullRange ? 0x80 : 0],
                      )
                    : [],
                ),
              ),
              box('stts', u32(0, 1, samples.length, TICKS)),
              box('stss', u32(0, keys.length, ...keys)),
              box('stsc', u32(0, 1, 1, samples.length, 1)),
              box('stsz', u32(0, 0, samples.length, ...samples.map((s) => s.data.length))),
              box('stco', u32(0, 1, offset)),
            ),
          ),
        ),
      ),
    )
  const start = file.length + moov(0).length + 8
  const size = samples.reduce((sum, sample) => sum + sample.data.length, 8)
  return concatBytes([
    file,
    moov(start),
    Uint8Array.from([...u32(size), ...ascii('mdat')]),
    ...samples.map((sample) => sample.data),
  ])
}
