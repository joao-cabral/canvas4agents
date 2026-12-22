// Exports in the browser: artboards (or one element) as PNG, SVG, PDF or HTML, and several of
// them as one ZIP (or one PDF). The page is copied in a hidden artboard iframe, made one SVG with
// its resources inlined, and drawn into pixels for PNG and PDF.
import type { ArtboardBridgeConfig } from '../srcdoc.js'
import { type AnimatedFormat, exportAnimatedSvg, exportAnimation } from './animation.js'
import { componentCode } from './component.js'
import {
  EXPORT_MIME,
  type ExportFormat,
  exportBaseName,
  exportEnding,
  isAnimatedFormat,
  uniqueNames,
} from './files.js'
import { captureExportSnapshot, type ExportFrameOptions } from './frame.js'
import { elementDocument } from './html.js'
import { createPdf } from './pdf.js'
import { rasterize } from './raster.js'
import { type ExportFetch, inlineSnapshot } from './svg.js'
import { createZip } from './zip.js'

/** An artboard to export, as the canvas shows it. */
export type ExportTarget = {
  /** Its name, for the file name. */
  name: string
  /** Its HTML (settled: an open text edit closed). */
  html: string
  /** Page width in px on the screen shown. */
  width: number
  /** An element of it (path of child indexes from `<body>`): the export is cropped to it. */
  path?: string
}

export type ExportOptions = {
  format: ExportFormat
  /** PNG, PDF, GIF, WebP and MP4 pixels per CSS px (the last three less on a large page). Default 2. */
  scale?: number
  /** PNG, WebP and animated SVG: no page background (an element alone on transparency). */
  transparent?: boolean
  /** The screen height `vh` measures. Default 900. */
  viewportHeight?: number
  /** The canvas's bridge options, so the page renders as there. */
  bridge?: Omit<ArtboardBridgeConfig, 'origin' | 'mode' | 'viewportHeight'>
  /** How images, fonts and style sheets are fetched to inline them. */
  fetch?: ExportFetch
  /** Called as the frames of a GIF, WebP or MP4 are drawn. */
  onFrame?: (done: number, total: number) => void
}

export type ExportedFile = {
  /** File name with its extension. */
  name: string
  data: Uint8Array
  mimeType: string
  /** Pixel size (PNG), or CSS px size (SVG). */
  width?: number
  height?: number
  /** Size in CSS px of what it shows (the page or the element), for images. */
  pageWidth?: number
  pageHeight?: number
  /** Resources that could not be inlined (no CORS, too large): they are missing from the image. */
  missing?: string[]
  /** Length of a GIF, WebP or MP4, in ms. */
  duration?: number
}

const suffix = (target: Pick<ExportTarget, 'path'>) => (target.path ? '-element' : '')

/**
 * The name {@link exportArtboards} gives its file, known before drawing it (a save dialog opens
 * first): `home@2x.png`, `home-element.svg`, `<name>.pdf` or `<name>-png.zip` for several.
 */
export function exportedFileName(
  targets: readonly Pick<ExportTarget, 'name' | 'path'>[],
  options: Pick<ExportOptions, 'format' | 'scale'> & { name: string },
): string {
  if (targets.length > 1) {
    const base = exportBaseName(options.name, 'canvas')
    return options.format === 'pdf' ? `${base}.pdf` : `${base}-${options.format}.zip`
  }
  const target = targets[0] ?? { name: options.name }
  const base = `${exportBaseName(target.name)}${suffix(target)}`
  const scale = options.scale ?? 2
  if (options.format === 'png') return `${base}${scale === 1 ? '' : `@${scale}x`}.png`
  return `${base}${exportEnding(options.format)}`
}

/** One artboard (or element) in one format. For PDF, a document of its page(s). */
export async function exportArtboard(
  target: ExportTarget,
  options: ExportOptions,
): Promise<ExportedFile> {
  const base = `${exportBaseName(target.name)}${suffix(target)}`
  if (options.format === 'html' || options.format === 'component') {
    const html =
      options.format === 'component'
        ? componentCode(target.html, target.path)
        : target.path
          ? elementDocument(target.html, target.path)
          : target.html
    if (html === undefined) throw new Error('The element is not in the artboard’s HTML.')
    return {
      name: `${base}${exportEnding(options.format)}`,
      data: new TextEncoder().encode(html),
      mimeType: EXPORT_MIME.html,
    }
  }
  const page = {
    html: target.html,
    width: target.width,
    ...(options.viewportHeight ? { viewportHeight: options.viewportHeight } : {}),
    ...(options.bridge ? { bridge: options.bridge } : {}),
    ...(target.path !== undefined ? { path: target.path } : {}),
  }
  if (isAnimatedFormat(options.format)) return exportMoving(target, page, options, base)
  const snapshot = await captureExportSnapshot({
    ...page,
    ...(options.transparent && options.format === 'png' ? { transparent: true } : {}),
  })
  const inlined = await inlineSnapshot(snapshot, options.fetch ? { fetch: options.fetch } : {})
  const missing = inlined.missing.length ? { missing: inlined.missing } : {}
  if (options.format === 'svg') {
    return {
      name: `${base}.svg`,
      data: new TextEncoder().encode(inlined.svg),
      mimeType: EXPORT_MIME.svg,
      width: inlined.width,
      height: inlined.height,
      pageWidth: inlined.width,
      pageHeight: inlined.height,
      ...missing,
    }
  }
  const image = await rasterize(inlined, {
    scale: options.scale ?? 2,
    alpha: Boolean(options.transparent && options.format === 'png'),
  })
  if (options.format === 'png') {
    return {
      name: `${base}${(options.scale ?? 2) === 1 ? '' : `@${options.scale ?? 2}x`}.png`,
      data: image.png,
      mimeType: EXPORT_MIME.png,
      width: image.width,
      height: image.height,
      pageWidth: image.cssWidth,
      pageHeight: image.cssHeight,
      ...missing,
    }
  }
  const pdf = await createPdf(
    [{ png: image.png, width: image.cssWidth, height: image.cssHeight }],
    { title: target.name },
  )
  return { name: `${base}.pdf`, data: pdf, mimeType: EXPORT_MIME.pdf, ...missing }
}

async function exportMoving(
  target: ExportTarget,
  page: ExportFrameOptions,
  options: ExportOptions,
  base: string,
): Promise<ExportedFile> {
  const { format } = options
  const name = `${base}${exportEnding(format)}`
  const mimeType = EXPORT_MIME[format]
  const from = {
    ...page,
    ...(options.transparent ? { transparent: true } : {}),
    ...(options.scale ? { scale: options.scale } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.onFrame ? { onFrame: options.onFrame } : {}),
  }
  try {
    if (format === 'animated-svg') {
      const { svg, width, height, missing } = await exportAnimatedSvg(from)
      return {
        name,
        data: new TextEncoder().encode(svg),
        mimeType,
        width,
        height,
        pageWidth: width,
        pageHeight: height,
        ...(missing.length ? { missing } : {}),
      }
    }
    const image = await exportAnimation(format as AnimatedFormat, from)
    return {
      name,
      data: image.data,
      mimeType,
      width: image.width,
      height: image.height,
      pageWidth: image.cssWidth,
      pageHeight: image.cssHeight,
      duration: image.duration,
      ...(image.missing.length ? { missing: image.missing } : {}),
    }
  } catch (cause) {
    throw new Error(`${target.name}: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

/**
 * Several artboards: one file each in a ZIP, or for PDF one document with a page per artboard
 * (`name` names the ZIP or the PDF). One artboard gives its own file.
 */
export async function exportArtboards(
  targets: readonly ExportTarget[],
  options: ExportOptions & { name: string; onProgress?: (done: number, total: number) => void },
): Promise<ExportedFile> {
  if (!targets.length) throw new Error('No artboard to export.')
  if (targets.length === 1) {
    const file = await exportArtboard(targets[0] as ExportTarget, options)
    options.onProgress?.(1, 1)
    return file
  }
  const missing = new Set<string>()
  if (options.format === 'pdf') {
    const pages = []
    for (const [index, target] of targets.entries()) {
      const png = await exportArtboard(target, { ...options, format: 'png', transparent: false })
      for (const url of png.missing ?? []) missing.add(url)
      pages.push({ png: png.data, width: png.pageWidth ?? 1, height: png.pageHeight ?? 1 })
      options.onProgress?.(index + 1, targets.length)
    }
    return {
      name: `${exportBaseName(options.name, 'canvas')}.pdf`,
      data: await createPdf(pages, { title: options.name }),
      mimeType: EXPORT_MIME.pdf,
      ...(missing.size ? { missing: [...missing] } : {}),
    }
  }
  const files: ExportedFile[] = []
  for (const [index, target] of targets.entries()) {
    const file = await exportArtboard(target, options)
    for (const url of file.missing ?? []) missing.add(url)
    files.push(file)
    options.onProgress?.(index + 1, targets.length)
  }
  const names = uniqueNames(files.map((file) => file.name))
  return {
    name: `${exportBaseName(options.name, 'canvas')}-${options.format}.zip`,
    data: createZip(
      files.map((file, index) => ({ name: names[index] as string, data: file.data })),
    ),
    mimeType: EXPORT_MIME.zip,
    ...(missing.size ? { missing: [...missing] } : {}),
  }
}
