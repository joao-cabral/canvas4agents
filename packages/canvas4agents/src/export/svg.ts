// An artboard as one SVG file: its page in a <foreignObject>, with the CSS and the images and
// fonts it loads inlined as data: URLs, because an SVG drawn as an image loads nothing from the
// network. The same SVG is what the PNG and PDF exports draw on a canvas.
//
// It is not a vector conversion: the HTML stays HTML inside the SVG. Browsers render it; design
// tools (Figma, Illustrator) import <foreignObject> partially or not at all.
import { toBase64 } from '../agent/live.js'
import {
  dropUnusedFontFaces,
  type ExportViewport,
  expandImports,
  pinDeclarations,
  pinViewportUnits,
  replaceCssUrls,
  replaceRoot,
  resolveMedia,
} from './css.js'

/** Part of the page in page px. */
export type ExportRect = { x: number; y: number; width: number; height: number }

/**
 * The page as the bridge copies it for an export (`exportSnapshot` command): its body as XHTML,
 * its style sheets in order (the text of those it could read, the address of the others), its
 * size, and the element's box when the export is one element.
 */
export type ExportSnapshot = {
  /** Page width (the artboard's) and height (its content, at most 20,000 px), in px. */
  width: number
  height: number
  /** The screen height the page's `vh` units measure. */
  viewportHeight: number
  /** Style sheets in cascade order: the text, or an `https` address to fetch. */
  css: ({ text: string } | { href: string })[]
  /** `<body …>…</body>` as XHTML, without scripts. */
  body: string
  /** The `<html>` element's attributes (escaped, each with a leading space), class aside. */
  rootAttributes: string
  /** The `<html>` element's class, with the class `:root` rules are rewritten to. */
  rootClass: string
  /** The class `:root` becomes (one of `rootClass`). */
  rootMarker: string
  /** Page background (a CSS color); empty for a transparent export. */
  background: string
  /** The characters the page shows (to leave out web fonts of other scripts). */
  text: string
  /** The element's box when exporting one element. */
  rect?: ExportRect
  /** With a time limit (`settle`): whether the images and fonts came in time. */
  settled?: boolean
}

/** Fetches an `https` resource for the export; `undefined` when it cannot (CORS, size, network). */
export type ExportFetch = (url: string) => Promise<{ data: Uint8Array; type: string } | undefined>

export type InlineOptions = {
  /** How resources are fetched. Default {@link fetchResource}. */
  fetch?: ExportFetch
  /** Most bytes inlined in all; past it, resources stay as links. Default 40 MB. */
  maxBytes?: number
  /** Shown in place of an image that could not be fetched (default: its link, which draws nothing). */
  missingImage?: string
  /** Keep the CSS animations running. Default: stopped. */
  animated?: boolean
}

/** Most bytes one resource may have. */
const MAX_RESOURCE_BYTES = 12 * 1024 * 1024

/**
 * The default {@link ExportFetch}: `fetch` without credentials or referrer, CORS required (what
 * fonts and images on CDNs allow), at most 12 MB.
 */
export const fetchResource: ExportFetch = async (url) => {
  try {
    const response = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) return undefined
    const declared = Number(response.headers.get('content-length') ?? 0)
    if (declared > MAX_RESOURCE_BYTES) return undefined
    const data = new Uint8Array(await response.arrayBuffer())
    if (data.length > MAX_RESOURCE_BYTES) return undefined
    return { data, type: (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '' }
  } catch {
    return undefined
  }
}

const FONT_TYPES: Record<string, string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  ttf: 'font/ttf',
  otf: 'font/otf',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
}

/** The MIME type of a resource: the server's, else its file extension's. */
function typeOf(url: string, given: string): string {
  if (given && given !== 'application/octet-stream' && given !== 'text/plain') return given
  const extension = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase() ?? ''
  return FONT_TYPES[extension] ?? (given || 'application/octet-stream')
}

const decodeEntities = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
const escapeAttribute = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** Media elements whose source attributes are fetched (not `<a href>`). */
const MEDIA_TAG = /<(img|image|feImage|input|video|source)\b[^>]*>/gi
const MEDIA_ATTRIBUTE = /(\s(?:src|href|xlink:href|poster)=")([^"]*)(")/gi
const STYLE_ATTRIBUTE = /(\sstyle=")([^"]*)(")/gi

async function replaceAsync(
  text: string,
  pattern: RegExp,
  replace: (match: RegExpMatchArray) => Promise<string>,
): Promise<string> {
  let out = ''
  let from = 0
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0
    out += text.slice(from, at) + (await replace(match))
    from = at + match[0].length
  }
  return out + text.slice(from)
}

/** The snapshot as an SVG document, with its images and fonts inlined where they could be. */
export type InlinedExport = {
  svg: string
  /** Size of the SVG (the page, or the element's box). */
  width: number
  height: number
  /** Resources left as links (no CORS, too large, unreachable): they do not show in images. */
  missing: string[]
}

/**
 * Builds the export SVG of a snapshot: fetches the style sheets it could not read, keeps the web
 * fonts of the characters it shows, inlines fonts and images as data: URLs, decides media
 * queries and viewport units for the artboard's screen (inside an SVG image they would measure
 * the image) and crops to `rect` when there is one.
 */
export async function inlineSnapshot(
  snapshot: ExportSnapshot,
  options: InlineOptions = {},
): Promise<InlinedExport> {
  const load = options.fetch ?? fetchResource
  const budget = { left: options.maxBytes ?? 40 * 1024 * 1024 }
  const missing = new Set<string>()
  const cache = new Map<string, Promise<string | undefined>>()
  const viewport: ExportViewport = { width: snapshot.width, height: snapshot.viewportHeight }

  const dataUrl = (url: string) => {
    let pending = cache.get(url)
    if (!pending) {
      pending = (async () => {
        const resource = await load(url)
        if (!resource || resource.data.length > budget.left) {
          missing.add(url)
          return undefined
        }
        budget.left -= resource.data.length
        return `data:${typeOf(url, resource.type)};base64,${toBase64(resource.data)}`
      })()
      cache.set(url, pending)
    }
    return pending
  }
  const text = async (url: string) => {
    const resource = await load(url)
    if (!resource) {
      missing.add(url)
      return undefined
    }
    return new TextDecoder().decode(resource.data)
  }

  const sheets: string[] = []
  for (const entry of snapshot.css) {
    const base = 'href' in entry ? entry.href : undefined
    const raw = 'text' in entry ? entry.text : await text(entry.href)
    if (raw === undefined) continue
    let css = await expandImports(raw, base, text)
    css = dropUnusedFontFaces(css, snapshot.text)
    css = resolveMedia(css, viewport)
    css = pinViewportUnits(css, viewport)
    css = await replaceCssUrls(css, base, dataUrl)
    sheets.push(replaceRoot(css, snapshot.rootMarker))
  }

  let body = await replaceAsync(snapshot.body, MEDIA_TAG, async ([tag]) =>
    replaceAsync(tag, MEDIA_ATTRIBUTE, async ([, before = '', value = '', after = '']) => {
      const url = decodeEntities(value)
      if (!/^https?:/i.test(url)) return `${before}${value}${after}`
      const inlined = await dataUrl(url)
      const shown = inlined ?? options.missingImage
      return `${before}${shown ? escapeAttribute(shown) : value}${after}`
    }),
  )
  body = await replaceAsync(
    body,
    STYLE_ATTRIBUTE,
    async ([, before = '', value = '', after = '']) => {
      const declarations = pinDeclarations(decodeEntities(value), viewport)
      const inlined = await replaceCssUrls(declarations, undefined, dataUrl)
      return `${before}${escapeAttribute(inlined)}${after}`
    },
  )

  const css = `${sheets.join('\n')}\n*{${options.animated ? '' : 'animation:none!important;'}transition:none!important;caret-color:transparent!important}`
  const box = snapshot.rect ?? { x: 0, y: 0, width: snapshot.width, height: snapshot.height }
  const width = Math.max(1, Math.round(box.width))
  const height = Math.max(1, Math.round(box.height))
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box.x} ${box.y} ${width} ${height}">`,
    snapshot.background
      ? `<rect x="${box.x}" y="${box.y}" width="${width}" height="${height}" fill="${escapeAttribute(snapshot.background)}"/>`
      : '',
    `<foreignObject x="0" y="0" width="${snapshot.width}" height="${snapshot.height}">`,
    `<html xmlns="http://www.w3.org/1999/xhtml"${snapshot.rootAttributes} class="${escapeAttribute(snapshot.rootClass)}">`,
    `<head><style><![CDATA[${css.split(']]>').join(']]]]><![CDATA[>')}]]></style></head>`,
    body,
    '</html></foreignObject></svg>',
  ].join('')
  return { svg, width, height, missing: [...missing] }
}
