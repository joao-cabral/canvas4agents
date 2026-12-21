// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mediaMatches, pinViewportUnits, resolveMedia } from './css.js'
import { inflate } from './deflate.js'
import { exportedFileName } from './export.js'
import {
  exportBaseName,
  exportDestination,
  exportFolder,
  extensionOf,
  isOutsidePath,
  joinOutside,
  uniqueNames,
} from './files.js'
import { elementDocument } from './html.js'
import { createPdf, PDF_MAX_PAGE_PX, pageHeights } from './pdf.js'
import { decodePng, encodePng, readPng } from './png.js'
import { crc32, createZip } from './zip.js'

/** One character per byte (TextDecoder's "latin1" is windows-1252 and changes some). */
const text = (bytes: Uint8Array) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')

/** Reads a ZIP back through its central directory, checking each entry's CRC. */
function readZip(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = zip.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const entries: { name: string; data: Uint8Array }[] = []
  for (let index = 0; index < count; index++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    const method = view.getUint16(at + 10, true)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const extra = view.getUint16(at + 30, true)
    const comment = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength))
    expect(method).toBe(0)
    expect(view.getUint32(local, true)).toBe(0x04034b50)
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const data = zip.subarray(start, start + size)
    expect(crc32(data)).toBe(crc)
    entries.push({ name, data })
    at += 46 + nameLength + extra + comment
  }
  return entries
}

/** Pages of a PDF: MediaBox sizes, and checks every xref offset points at its object. */
function readPdf(pdf: Uint8Array) {
  const source = text(pdf)
  expect(source.startsWith('%PDF-1.4\n')).toBe(true)
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n?$/.exec(source)?.[1])
  expect(source.slice(startxref, startxref + 4)).toBe('xref')
  const [, , count] = /xref\n(\d+) (\d+)\n/.exec(source.slice(startxref)) ?? []
  const lines = source
    .slice(startxref)
    .split('\n')
    .slice(3, 2 + Number(count))
  lines.forEach((line, index) => {
    expect(line).toHaveLength(19)
    const offset = Number(line.slice(0, 10))
    expect(source.slice(offset, offset + `${index + 1} 0 obj`.length)).toBe(`${index + 1} 0 obj`)
  })
  const pages = [
    ...source.matchAll(/\/Type \/Page \/Parent[\s\S]*?\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g),
  ]
  return {
    count: Number(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(source)?.[1]),
    sizes: pages.map((match) => [Number(match[1]), Number(match[2])]),
    source,
  }
}

/** A solid RGBA image in bands. */
function solid(width: number, height: number, rgba: number[], bandRows = 3) {
  const bands: Uint8Array[] = []
  for (let top = 0; top < height; top += bandRows) {
    const rows = Math.min(bandRows, height - top)
    const band = new Uint8Array(width * rows * 4)
    for (let index = 0; index < band.length; index += 4) band.set(rgba, index)
    bands.push(band)
  }
  return bands
}

describe('zip', () => {
  it('stores files that read back with their names, data and CRC', () => {
    const zip = createZip([
      { name: 'home.png', data: new Uint8Array([1, 2, 3]) },
      { name: 'página/ação.html', data: new TextEncoder().encode('<p>olá</p>') },
      { name: 'empty.txt', data: new Uint8Array(0) },
    ])
    const entries = readZip(zip)
    expect(entries.map((entry) => entry.name)).toEqual([
      'home.png',
      'página/ação.html',
      'empty.txt',
    ])
    expect([...(entries[0]?.data ?? [])]).toEqual([1, 2, 3])
    expect(new TextDecoder().decode(entries[1]?.data)).toBe('<p>olá</p>')
  })

  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })
})

describe('png', () => {
  it('encodes bands into a PNG that zlib and the decoder read back', async () => {
    const pixels = solid(5, 7, [10, 200, 30, 255])
    const png = await encodePng({ width: 5, height: 7, bands: pixels })
    const info = readPng(png)
    expect(info).toMatchObject({ width: 5, height: 7, bitDepth: 8, colorType: 2 })
    // A plain zlib stream of filtered rows.
    expect(await inflate(info.data)).toHaveLength(7 * (5 * 3 + 1))
    const decoded = await decodePng(png)
    expect([...decoded.pixels.subarray(0, 4)]).toEqual([10, 200, 30, 255])
    expect([...decoded.pixels.subarray(-4)]).toEqual([10, 200, 30, 255])
  })

  it('keeps transparency when asked', async () => {
    const png = await encodePng({
      width: 4,
      height: 2,
      alpha: true,
      bands: solid(4, 2, [0, 0, 0, 0]),
    })
    expect(readPng(png).colorType).toBe(6)
    expect((await decodePng(png)).pixels.every((byte) => byte === 0)).toBe(true)
  })

  it('refuses what is not a PNG', () => {
    expect(() => readPng(new Uint8Array(40))).toThrow('Not a PNG')
  })
})

describe('pdf', () => {
  it('writes one page per image, sized in points, with a valid xref', async () => {
    const wide = await encodePng({ width: 20, height: 10, bands: solid(20, 10, [255, 0, 0, 255]) })
    const tall = await encodePng({ width: 4, height: 8, bands: solid(4, 8, [0, 0, 255, 255]) })
    const pdf = await createPdf(
      [
        { png: wide, width: 1280, height: 640 },
        { png: tall, width: 390, height: 780 },
      ],
      { title: 'Página' },
    )
    const read = readPdf(pdf)
    expect(read.count).toBe(2)
    expect(read.sizes).toEqual([
      [960, 480],
      [292.5, 585],
    ])
    // A UTF-16 title, and the RGB PNG rows embedded as they are (PNG predictor).
    expect(read.source).toContain('/Title <FEFF0050')
    expect(read.source).toContain('/Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns 20')
  })

  it('lays an RGBA image on white', async () => {
    const png = await encodePng({
      width: 2,
      height: 1,
      alpha: true,
      bands: [new Uint8Array([0, 0, 0, 0, 0, 0, 0, 255])],
    })
    const read = readPdf(await createPdf([{ png, width: 2, height: 1 }]))
    const stream = /\/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/.exec(read.source)
    const start = (stream?.index ?? 0) + (stream?.[0].length ?? 0)
    const data = new Uint8Array(
      [...read.source.slice(start, start + Number(stream?.[1]))].map((c) => c.charCodeAt(0)),
    )
    expect([...(await inflate(data))]).toEqual([255, 255, 255, 0, 0, 0])
  })

  it('cuts a page taller than viewers open into equal pages', async () => {
    expect(pageHeights(1000)).toEqual([1000])
    expect(pageHeights(PDF_MAX_PAGE_PX * 2 + 1)).toHaveLength(3)
    const png = await encodePng({ width: 2, height: 4, bands: solid(2, 4, [9, 9, 9, 255]) })
    const read = readPdf(
      await createPdf([{ png, width: 100, height: 300 }], { maxPageHeight: 100 }),
    )
    expect(read.count).toBe(3)
    expect(read.sizes).toEqual([
      [75, 75],
      [75, 75],
      [75, 75],
    ])
  })
})

describe('css for the export screen', () => {
  const desktop = { width: 1280, height: 900 }
  const mobile = { width: 390, height: 844 }

  it('decides media queries on the artboard width', () => {
    expect(mediaMatches('(max-width: 600px)', mobile)).toBe(true)
    expect(mediaMatches('(max-width: 600px)', desktop)).toBe(false)
    expect(mediaMatches('screen and (min-width: 768px)', desktop)).toBe(true)
    expect(mediaMatches('print', desktop)).toBe(false)
    expect(mediaMatches('(prefers-color-scheme: dark)', desktop)).toBe(false)
    expect(mediaMatches('(width >= 1000px)', desktop)).toBe(true)
  })

  it('keeps the rules of matching blocks and drops the others', () => {
    const css =
      '.a{color:red}@media (max-width:600px){.a{color:blue}}@media (min-width:601px){.b{x:1}}'
    expect(resolveMedia(css, mobile)).toBe('.a{color:red}.a{color:blue}')
    expect(resolveMedia(css, desktop)).toBe('.a{color:red}.b{x:1}')
  })

  it('pins viewport units in declarations, not in selectors or urls', () => {
    const css = '.h-\\[100vh\\]{height:100vh;width:50vw;background:url(a-10vh.png)}'
    expect(pinViewportUnits(css, desktop)).toBe(
      '.h-\\[100vh\\]{height:900px;width:640px;background:url(a-10vh.png)}',
    )
  })
})

describe('element HTML', () => {
  const page =
    '<!doctype html><html lang="pt"><head><title>Home</title><link rel="stylesheet" href="https://x.test/a.css"><style>.card{padding:8px}</style></head>' +
    '<body class="dark"><header><h1>Hi</h1></header><main id="m"><div class="card"><p>One</p></div><div>Two</div></main><script>alert(1)</script></body></html>'

  it('keeps the head and wraps the element in its ancestors without their boxes', () => {
    const html = elementDocument(page, '1.0') ?? ''
    expect(html).toContain('<link rel="stylesheet" href="https://x.test/a.css">')
    expect(html).toContain('<style>.card{padding:8px}</style>')
    expect(html).toContain('<body class="dark">')
    expect(html).toContain(
      '<main id="m" style="display:contents"><div class="card"><p>One</p></div></main>',
    )
    expect(html).not.toContain('Two')
    expect(html).not.toContain('alert(1)')
  })

  it('answers undefined for an element that is not there', () => {
    expect(elementDocument(page, '5')).toBeUndefined()
  })
})

describe('export file names and folder', () => {
  it('makes file names from artboard names', () => {
    expect(exportBaseName('Página Inicial · Mobile')).toBe('pagina-inicial-mobile')
    expect(exportBaseName('***')).toBe('artboard')
    expect(uniqueNames(['a.png', 'A.png', 'a.png'])).toEqual(['a.png', 'A-2.png', 'a-3.png'])
  })

  it('takes folders inside the project only', () => {
    expect(exportFolder(undefined)).toBe('.canvas4agents/exports')
    expect(exportFolder('exports/./pdf/')).toBe('exports/pdf')
    expect(exportFolder('.')).toBe('')
    expect(() => exportFolder('../out')).toThrow('goes out of the project')
    expect(() => exportFolder('a/../../out')).toThrow('goes out of the project')
    expect(() => exportFolder('/etc')).toThrow('not inside the project')
    expect(() => exportFolder('~/Desktop')).toThrow('not inside the project')
    expect(() => exportFolder('C:/x')).toThrow('not inside the project')
    expect(() => exportFolder('a\\b')).toThrow('use "/"')
  })

  it('tells a place outside the project from a folder inside it', () => {
    for (const where of [
      '/Users/ana',
      '~',
      '~/Desktop',
      'C:\\Users',
      'c:/x',
      '\\\\server\\share',
    ]) {
      expect([where, isOutsidePath(where)]).toEqual([where, true])
    }
    for (const where of ['exports', '.', '', '~ana', 'a/~']) {
      expect([where, isOutsidePath(where)]).toEqual([where, false])
    }
    expect(extensionOf('/a.b/home@2x.PNG')).toBe('png')
    expect(extensionOf('/a.b/home')).toBe('')
    expect(extensionOf('.hidden')).toBe('')
  })

  it('reads canvas_export’s path: the project, a folder or a file outside', () => {
    expect(exportDestination(undefined, 'png')).toEqual({
      kind: 'project',
      folder: '.canvas4agents/exports',
    })
    expect(exportDestination('out', 'png')).toEqual({ kind: 'project', folder: 'out' })
    expect(exportDestination('~/Desktop/', 'png')).toEqual({ kind: 'folder', path: '~/Desktop' })
    expect(exportDestination('/', 'png')).toEqual({ kind: 'folder', path: '/' })
    // A folder whose name has a dot is still a folder.
    expect(exportDestination('/Users/ana/my.site', 'pdf')).toEqual({
      kind: 'folder',
      path: '/Users/ana/my.site',
    })
    expect(exportDestination(' ~/Desktop/Home.PNG ', 'png')).toEqual({
      kind: 'file',
      path: '~/Desktop/Home.PNG',
    })
    expect(exportDestination('C:\\Users\\Ana\\a.pdf', 'pdf')).toEqual({
      kind: 'file',
      path: 'C:\\Users\\Ana\\a.pdf',
    })
    expect(() => exportDestination('~/Desktop/a.svg', 'png')).toThrow(
      'ends in .svg, but the format is png',
    )
    expect(() => exportDestination('~/Desktop/.a.png', 'png')).toThrow('must not start with a dot')
    expect(() => exportDestination('~/Desktop/a.jpg', 'png')).toThrow('does not write')
    expect(() => exportDestination('/Users/ana/../bob', 'png')).toThrow('has ".."')
    expect(() => exportDestination('/a\u0000b', 'png')).toThrow('characters')
    expect(() => exportDestination('../out', 'png')).toThrow('goes out of the project')
    expect(joinOutside('~/Desktop/', 'a.png')).toBe('~/Desktop/a.png')
    expect(joinOutside('C:\\Users\\Ana', 'a.png')).toBe('C:\\Users\\Ana\\a.png')
  })

  it('knows the name of an export before drawing it', () => {
    const one = [{ name: 'Home Page' }]
    expect(exportedFileName(one, { format: 'png', scale: 2, name: 'Main' })).toBe(
      'home-page@2x.png',
    )
    expect(exportedFileName(one, { format: 'png', scale: 1, name: 'Main' })).toBe('home-page.png')
    expect(exportedFileName([{ name: 'Home', path: '0.1' }], { format: 'svg', name: 'Main' })).toBe(
      'home-element.svg',
    )
    const two = [{ name: 'A' }, { name: 'B' }]
    expect(exportedFileName(two, { format: 'pdf', name: 'My Site' })).toBe('my-site.pdf')
    expect(exportedFileName(two, { format: 'html', name: 'My Site' })).toBe('my-site-html.zip')
  })
})
