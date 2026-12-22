import { describe, expect, test } from 'vitest'
import { animationSpan } from './animation.js'
import { componentCode } from './component.js'
import { exportDestination, exportEnding, exportFileName } from './files.js'
import { GifWriter, gifPalette } from './gif.js'
import { createMp4 } from './mp4.js'
import { createAnimatedWebp } from './webp.js'

const motion = { count: 1, infinite: false, time: 0, playing: false, duration: 0 }
const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes)

describe('what an animation export shows', () => {
  test('an entrance ends on a pause; endless ones alone loop with no jump', () => {
    expect(animationSpan({ ...motion, end: 600, loop: 0, loopStart: 0 })).toEqual({
      from: 0,
      to: 600,
      hold: 1200,
    })
    expect(animationSpan({ ...motion, end: 0, loop: 800, loopStart: 200 })).toEqual({
      from: 200,
      to: 1000,
      hold: 0,
    })
    // A spinner next to an entrance keeps turning while the finished state shows.
    expect(animationSpan({ ...motion, end: 600, loop: 800, loopStart: 0 })).toEqual({
      from: 0,
      to: 1800,
      hold: 0,
    })
    // A slow loop that starts after the entrance is not cut half way.
    expect(animationSpan({ ...motion, end: 4250, loop: 4000, loopStart: 4500 }).to).toBe(8500)
  })
})

/** Reads back the frames of a GIF: delays (cs) and the palette indexes of each. */
function readGif(gif: Uint8Array) {
  const frames: { delay: number; box: number[]; indexes: number[] }[] = []
  const u16 = (at: number) => (gif[at] as number) | ((gif[at + 1] as number) << 8)
  let at = 13 + 768
  let delay = 0
  const blocks = () => {
    const out: number[] = []
    while (gif[at]) {
      out.push(...gif.subarray(at + 1, at + 1 + (gif[at] as number)))
      at += 1 + (gif[at] as number)
    }
    at++
    return out
  }
  while (gif[at] !== 0x3b) {
    if (gif[at] === 0x21) {
      if (gif[at + 1] === 0xf9) delay = u16(at + 4)
      at += 2
      blocks()
      continue
    }
    const box = [1, 3, 5, 7].map((offset) => u16(at + offset))
    at += 11
    const data = blocks()
    const indexes: number[] = []
    let table: number[][] = []
    let width = 9
    let bit = 0
    let previous: number[] | undefined
    for (;;) {
      let code = 0
      for (let index = 0; index < width; index++, bit++) {
        code |= (((data[bit >> 3] as number) >> (bit & 7)) & 1) << index
      }
      if (code === 257) break
      if (code === 256) {
        table = Array.from({ length: 256 }, (_, index) => [index])
        table.push([], [])
        width = 9
        previous = undefined
        continue
      }
      const entry =
        table[code] ?? ([...(previous as number[]), (previous as number[])[0]] as number[])
      indexes.push(...entry)
      if (previous && table.length < 4096) table.push([...previous, entry[0] as number])
      if (table.length === 1 << width && width < 12) width++
      previous = entry
    }
    frames.push({ delay, box, indexes })
  }
  return frames
}

describe('the GIF writer', () => {
  test('writes frames a decoder reads back, through a full LZW table', () => {
    const [width, height] = [160, 120]
    const pixels = new Uint8Array(width * height * 4).fill(255)
    let seed = 7
    const colors = Array.from({ length: 200 }, (_, index) => index * 70_001)
    for (let at = 0; at < width * height; at++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      const color = colors[(seed >> 8) % colors.length] as number
      pixels.set([(color >> 16) & 255, (color >> 8) & 255, color & 255], at * 4)
    }
    const palette = gifPalette([pixels])
    const gif = new GifWriter(width, height, palette)
    gif.add(pixels, 40)
    // The same frame again only lasts longer; then one pixel changes.
    gif.add(pixels, 40)
    const next = pixels.slice()
    next.set(pixels.subarray(0, 3), (5 * width + 9) * 4)
    next[(5 * width + 9) * 4] = ((next[(5 * width + 9) * 4] as number) + 128) & 255
    gif.add(next, 1000)
    const frames = readGif(gif.finish())
    expect(frames.map((frame) => frame.delay)).toEqual([8, 100])
    expect(frames[1]?.box).toEqual([9, 5, 1, 1])
    const drawn = (frames[0]?.indexes ?? []).map((index) => palette[index])
    const wanted = Array.from(
      { length: width * height },
      (_, at) =>
        ((pixels[at * 4] as number) << 16) |
        ((pixels[at * 4 + 1] as number) << 8) |
        (pixels[at * 4 + 2] as number),
    )
    expect(drawn).toEqual(wanted)
  })

  test('keeps the page’s main colors exact among thousands', () => {
    const pixels = new Uint8Array(20_000 * 4)
    for (let at = 0; at < 20_000; at++) {
      pixels.set(at < 9000 ? [37, 99, 235] : [at % 256, (at >> 3) % 256, (at >> 6) % 256], at * 4)
    }
    const palette = gifPalette([pixels])
    expect(palette.length).toBeLessThanOrEqual(255)
    expect(palette).toContain((37 << 16) | (99 << 8) | 235)
  })
})

test('an animated WebP keeps only the image data, and refuses another image type', () => {
  const still = Uint8Array.from([
    ...new TextEncoder().encode('RIFF'),
    ...[24, 0, 0, 0],
    ...new TextEncoder().encode('WEBPEXIF'),
    ...[1, 0, 0, 0, 9, 0],
    ...new TextEncoder().encode('VP8L'),
    ...[2, 0, 0, 0, 5, 6],
  ])
  const frame = { webp: still, x: 2, y: 4, width: 2, height: 2, duration: 33 }
  const webp = createAnimatedWebp(10, 10, [frame])
  expect(new DataView(webp.buffer).getUint32(4, true)).toBe(webp.length - 8)
  expect(text(webp)).toContain('ANMF')
  expect(text(webp)).toContain('VP8L')
  expect(text(webp)).not.toContain('EXIF')
  const png = { ...frame, webp: Uint8Array.from([137, 80, 78, 71]) }
  expect(() => createAnimatedWebp(10, 10, [png])).toThrow('does not write WebP')
})

test('an MP4 points at its first sample', () => {
  const sample = Uint8Array.from([0, 0, 0, 1, 0x65])
  const mp4 = createMp4({
    width: 16,
    height: 16,
    fps: 30,
    description: Uint8Array.from([1]),
    samples: [{ data: sample, key: true }],
  })
  const at = text(mp4).indexOf('stco') + 12
  const offset = new DataView(mp4.buffer).getUint32(at)
  expect([...mp4.subarray(offset)]).toEqual([...sample])
})

describe('component code', () => {
  const page = `<!doctype html><html><head><style>
:root { --accent: #2563eb }
* { box-sizing: border-box }
body { margin: 0; padding: 48px; color: #111; font-family: "Inter", sans-serif }
.card { padding: 20px; line-height: 1.5 }
.card .go { background: var(--accent) }
.go:hover { opacity: .8 }
.other { color: red }
@media (max-width: 600px) { .go { width: 100% } .other { width: 1px } }
.go { animation: pulse 1s infinite }
@keyframes pulse { to { opacity: .5 } }
@keyframes unused { to { opacity: 0 } }
</style></head><body><div class="card"><button class="go">Go</button></div><p class="other">x</p></body></html>`

  test('has the element and only the CSS it uses, none of it on the project around it', () => {
    const code = componentCode(page, '0.0') as string
    expect(code).toContain('<button class="go">Go</button>')
    expect(code).toContain('.go:hover')
    expect(code).toContain('@keyframes pulse')
    expect(code).toMatch(/@media \(max-width: 600px\) \{\s+\.go/)
    expect(code).not.toMatch(/unused|other/)
    // What the page set for everything is on the code's own root, without the page's box.
    expect(code).toMatch(/\.canvas-component \{\s*--accent: #2563eb/)
    expect(code).toMatch(/\.canvas-component \{\s*color: #111/)
    expect(code).toContain(':where(.canvas-component), :where(.canvas-component) *')
    expect(code).not.toContain('48px')
    expect(code).not.toMatch(/^(body|\*|:root)/m)
    // `.card .go` needs its ancestor, which comes without its box.
    expect(code).toContain('<div class="card" style="display:contents">')
  })

  test('of the whole artboard keeps the page’s own look on the root', () => {
    const code = componentCode(page) as string
    expect(code).toMatch(/\.canvas-component \{[^}]*padding: 48px/)
    expect(code).toContain('<p class="other">x</p>')
    expect(componentCode(page, '7')).toBeUndefined()
  })
})

test('the new formats have their own endings, and paths that match them', () => {
  expect(exportEnding('animated-svg')).toBe('-animated.svg')
  expect(exportFileName('home.gif')).toBe('home.gif')
  expect(exportDestination('~/Desktop/a.svg', 'animated-svg')).toEqual({
    kind: 'file',
    path: '~/Desktop/a.svg',
  })
  expect(() => exportDestination('~/Desktop/a.png', 'gif')).toThrow('name it .gif')
})
