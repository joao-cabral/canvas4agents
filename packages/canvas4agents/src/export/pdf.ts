// A minimal PDF writer for images: one image per artboard (a PNG), shown on pages of its size. An
// RGB PNG goes in as it is (its compressed rows are what PDF's FlateDecode with the PNG predictor
// reads), so a page costs no re-encoding; other PNGs are decoded and laid on white.
import { concatBytes, deflate } from './deflate.js'
import { decodePng, readPng } from './png.js'

/** A CSS px is 1/96 in; a PDF point 1/72 in. */
export const PT_PER_PX = 0.75

/**
 * Tallest page in CSS px: 14,400 pt (200 in) is the largest page Acrobat opens. A taller image is
 * cut into equal pages under it.
 */
export const PDF_MAX_PAGE_PX = 19_200

export type PdfImage = {
  /** A PNG of the page (any scale). */
  png: Uint8Array
  /** Its size in CSS px: the page is this size (taller images are cut into several pages). */
  width: number
  height: number
}

export type PdfOptions = {
  /** Document title (the viewer's window title). */
  title?: string
  /** Tallest page, in CSS px. Default {@link PDF_MAX_PAGE_PX}. */
  maxPageHeight?: number
}

const encoder = new TextEncoder()

/** A PDF text string: ASCII in parentheses, anything else in UTF-16BE hex. */
function pdfString(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text)) return `(${text.replace(/[\\()]/g, (char) => `\\${char}`)})`
  let hex = 'FEFF'
  for (let index = 0; index < text.length; index++) {
    hex += text.charCodeAt(index).toString(16).padStart(4, '0').toUpperCase()
  }
  return `<${hex}>`
}

const num = (value: number) => {
  const rounded = Math.round(value * 1000) / 1000
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

/** The image's XObject dictionary and data. */
async function imageObject(png: Uint8Array): Promise<{ dict: string; data: Uint8Array }> {
  const info = readPng(png)
  if (info.bitDepth === 8 && info.colorType === 2 && info.interlace === 0) {
    return {
      dict: `/Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${info.width} >>`,
      data: info.data,
    }
  }
  // RGBA (or gray): composite on white and store the rows unfiltered.
  const { width, height, pixels } = await decodePng(png)
  const rows = new Uint8Array(width * height * 3)
  for (let index = 0, out = 0; index < pixels.length; index += 4, out += 3) {
    const alpha = (pixels[index + 3] as number) / 255
    for (let channel = 0; channel < 3; channel++) {
      rows[out + channel] = Math.round(
        (pixels[index + channel] as number) * alpha + 255 * (1 - alpha),
      )
    }
  }
  return {
    dict: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
    data: await deflate(rows),
  }
}

/** Page heights (CSS px) that cut `height` into equal pages no taller than `max`. */
export function pageHeights(height: number, max = PDF_MAX_PAGE_PX): number[] {
  const count = Math.max(1, Math.ceil(height / max))
  return Array.from({ length: count }, () => height / count)
}

/**
 * A PDF with each image on pages of its size (one page, or several equal ones when it is taller
 * than `maxPageHeight`). Text is not selectable: the pages are images.
 */
export async function createPdf(
  images: readonly PdfImage[],
  options: PdfOptions = {},
): Promise<Uint8Array> {
  if (!images.length) throw new Error('A PDF needs at least one image.')
  const objects: (string | { dict: string; data: Uint8Array })[] = []
  const add = (body: string | { dict: string; data: Uint8Array }) => {
    objects.push(body)
    return objects.length
  }
  // 1: catalog, 2: pages, 3: info (filled in below).
  add('')
  add('')
  add(
    `<< /Producer (canvas4agents)${options.title ? ` /Title ${pdfString(options.title)}` : ''} /CreationDate (D:${pdfDate(new Date())}) >>`,
  )
  const pages: number[] = []
  for (const image of images) {
    if (!(image.width > 0 && image.height > 0)) throw new Error('An image without a size.')
    const xobject = await imageObject(image.png)
    const imageId = add(xobject)
    const width = image.width * PT_PER_PX
    const total = image.height * PT_PER_PX
    let top = 0
    for (const pageHeight of pageHeights(image.height, options.maxPageHeight)) {
      const height = pageHeight * PT_PER_PX
      // The image's top sits `top` pt above the page's top edge; the page box clips the rest.
      const bottom = height + top - total
      const content = encoder.encode(
        `q ${num(width)} 0 0 ${num(total)} 0 ${num(bottom)} cm /Im0 Do Q`,
      )
      const contentId = add({ dict: '', data: content })
      pages.push(
        add(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`,
        ),
      )
      top += height
    }
  }
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>'
  objects[1] = `<< /Type /Pages /Kids [${pages.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`

  // The second line marks the file as binary: four bytes above 127 (not their UTF-8).
  const header = concatBytes([
    encoder.encode('%PDF-1.4\n%'),
    new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 10]),
  ])
  const parts: Uint8Array[] = [header]
  let length = header.length
  const offsets: number[] = []
  objects.forEach((body, index) => {
    offsets.push(length)
    const id = index + 1
    const chunk =
      typeof body === 'string'
        ? [encoder.encode(`${id} 0 obj\n${body}\nendobj\n`)]
        : [
            encoder.encode(
              `${id} 0 obj\n<< ${body.dict}${body.dict ? ' ' : ''}/Length ${body.data.length} >>\nstream\n`,
            ),
            body.data,
            encoder.encode('\nendstream\nendobj\n'),
          ]
    for (const part of chunk) {
      parts.push(part)
      length += part.length
    }
  })
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>`,
    'startxref',
    String(length),
    '%%EOF',
    '',
  ].join('\n')
  parts.push(encoder.encode(xref))
  return concatBytes(parts)
}

function pdfDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
}
