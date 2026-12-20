import { BRIDGE_SOURCE } from './bridge-script.js'
import {
  type ArtboardGuides,
  artboardAttributes,
  DEFAULT_ATTRIBUTE_PREFIX,
  DEFAULT_MAX_HTML_BYTES,
  DEFAULT_MAX_INSERT_HTML,
} from './protocol.js'

/**
 * Content Security Policy applied to every artboard by default.
 *
 * The real boundary is the iframe sandbox (`allow-scripts` without `allow-same-origin`: an opaque
 * origin with no access to the host's cookies, storage or DOM). On top of it this policy:
 * - blocks every network call made by scripts (`connect-src 'none'`), forms and nested frames;
 * - allows inline scripts and styles (the bridge itself is inline, and AI-generated pages rely on
 *   them) and `https:` scripts and style sheets (CDNs such as Tailwind or a font provider);
 * - allows images, fonts and media from `https:`, `data:` and `blob:`.
 *
 * A `<meta>` CSP cannot be loosened by a later one, and removing the element does not revoke it.
 * Pass your own `csp` to tighten or relax it.
 */
export const DEFAULT_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' https:",
  "style-src 'unsafe-inline' https:",
  'img-src data: blob: https:',
  'font-src data: https:',
  'media-src data: blob: https:',
  "connect-src 'none'",
  "form-action 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
].join('; ')

/** Default mobile breakpoint for `applyStyle` with `scope: 'mobile'`. */
export const DEFAULT_MOBILE_MEDIA = '(max-width: 767px)'

/**
 * Colors the canvas uses. The bridge paints `comment` (the comment-mode cursor) and `preview`
 * (the box of atomic block previews) inside the iframe, where host CSS variables do not reach, so
 * they are plain CSS colors. `selection` and `hover` are for the host's own outlines (the bridge
 * only reports rectangles); they live here so a host and its overlays share one palette.
 */
export type ArtboardColors = {
  selection: string
  hover: string
  comment: string
  preview: { bg: string; fg: string; border: string; stripe: string }
}

/** Neutral defaults (zinc greys, blue accent). */
export const DEFAULT_COLORS: ArtboardColors = {
  selection: '#2563eb',
  hover: '#60a5fa',
  comment: '#2563eb',
  preview: { bg: '#fafafa', fg: '#3f3f46', border: '#a1a1aa', stripe: '#e4e4e780' },
}

/** A component kind of the page (see {@link ArtboardBridgeConfig.kinds}). */
export type ArtboardKind = {
  /** Name reported on nodes and layers (`[a-z][a-z0-9-]*`). */
  kind: string
  /** CSS selector of the component's root (an invalid selector is ignored). */
  match: string
  /**
   * Treated as a whole: a click picks the root, children do not show in layers, no text editing
   * or commands inside, nothing is dropped inside. The root can still be moved, duplicated and
   * styled. Pair it with the `previews` command for blocks that do not run on the canvas.
   */
  atomic?: boolean
  /** Hidden until opened (a popup): selecting inside opens it on the canvas. */
  overlay?: boolean
}

/**
 * Icon style sheet loaded only when the page uses icons (a big icon font can cost ~10 MB of memory
 * per document).
 */
export type ArtboardIconSheet = {
  /** URL of the style sheet (must be allowed by the CSP's `style-src`). */
  href: string
  /** CSS selector of an icon element; checked again after every change inside the artboard. */
  selector?: string
  /**
   * Host-side check on the initial HTML: `true` loads the sheet with the page. Without it, the
   * sheet loads as soon as the bridge finds `selector` (or always, when there is no selector).
   */
  detect?: (html: string) => boolean
}

/** Structural blocks for outlines and section insertion (CSS selectors). */
export type ArtboardStructure = {
  /** Default: `section, [data-<prefix>-section]`. */
  section?: string
  /** A row of columns (its outline would double its columns'). Default: `[data-<prefix>-row]`. */
  row?: string
  /** Default: `[data-<prefix>-column]`. */
  column?: string
}

export type ArtboardBridgeMode = 'canvas' | 'prototype'

export type ArtboardBridgeConfig = {
  /**
   * Origin of the host app: the bridge only posts to it (`targetOrigin`). An opaque origin
   * (`"null"`, a host page in a sandbox without `allow-same-origin`, as chat clients serve MCP
   * Apps) cannot be a target: the bridge then posts with `"*"`, still only to its parent.
   */
  origin: string
  /** `canvas` = editing (default); `prototype` = navigation only (anchors scroll, Escape exits). */
  mode?: ArtboardBridgeMode
  /** Screen height in px used to pin `vh` units (canvas mode). Default 900. */
  viewportHeight?: number
  /**
   * Scroll mode: same editing, but the iframe has a fixed height and the document scrolls inside
   * it, like a browser. The wheel stays with the page (not the host's pan/zoom) and each scroll
   * emits `scroll` so the host can move pins and outlines; rectangles are in the iframe viewport.
   */
  scroll?: boolean
  /** Component kinds of the page (`kind` on nodes and layers). */
  kinds?: readonly ArtboardKind[]
  /** Content Security Policy of the artboard. Default {@link DEFAULT_CSP}. */
  csp?: string
  /**
   * Head tags (`<link>`, `<style>`, `<meta>`, `<script>`) injected before the author's head, to
   * render the draft as the published page will look. Each tag is marked and removed by
   * `serialize`. Default: none.
   */
  baseHead?: string
  /** CSS injected before the author's styles (after `baseHead`). Default: none. */
  baseCss?: string
  /** Ceiling for HTML answers and snapshots (characters). Default 400 KB. */
  maxHtmlBytes?: number
  /** Ceiling for the HTML of one inserted element (characters). Default {@link DEFAULT_MAX_INSERT_HTML}. */
  maxInsertHtml?: number
  /** Canvas colors. Default {@link DEFAULT_COLORS}. */
  colors?: Partial<Omit<ArtboardColors, 'preview'>> & {
    preview?: Partial<ArtboardColors['preview']>
  }
  /** Icon sheet loaded on demand. Default: none. */
  iconSheet?: ArtboardIconSheet
  /**
   * Prefix of the bridge's attributes and classes (`[a-z][a-z0-9]{0,15}`): `data-<prefix>-node`,
   * `data-<prefix>-locked`, `<prefix>-mobile-styles`, `<prefix>r-xxxxxx`. Default `c4a`. Page
   * attributes such as `locked`, `cta` and `section` stay in the saved HTML, so keep the prefix
   * stable for a given document.
   */
  attributePrefix?: string
  /** Structural blocks (outlines, where new sections go). */
  structure?: ArtboardStructure
  /**
   * Attributes that get a fresh random value on `duplicate` (per-instance keys of your
   * components), besides `id`. A RegExp (or its source) tested against attribute names.
   */
  regenerateOnDuplicate?: RegExp | string
  /** Media query for mobile styles. Default {@link DEFAULT_MOBILE_MEDIA}. */
  mobileMedia?: string
}

/** Builds the guides payload for the `guides` command with neutral colors. */
export function artboardGuides(
  labels: ArtboardGuides['labels'] = {
    section: 'Empty section',
    column: 'Empty column',
    box: 'Empty container',
  },
  options: { dark?: boolean } = {},
): ArtboardGuides {
  // The page always sits on its own background (white or the author's dark), not the host's: the
  // dashed line is a mid grey visible on both, and only the empty label follows the host theme.
  return {
    labels,
    theme: {
      line: '#71717a',
      soft: '#71717a99',
      fg: options.dark ? '#f4f4f5' : '#52525b',
      bg: options.dark ? '#27272ae6' : '#f4f4f5e6',
    },
  }
}

/** Comment-mode cursor (a speech bubble) with its tip at the bottom left. */
function commentCursor(color: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M3 25V13C3 7.5 7.5 3 13 3h2c5.5 0 10 4.5 10 10s-4.5 10-10 10H5z" fill="${color}" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 25, crosshair`
}

function escapeAttribute(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/** JSON safe inside `<script>`: an escaped `<` neither closes the tag nor opens a comment. */
function scriptJson(value: unknown) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, (char) => (char === '\u2028' ? '\\u2028' : '\\u2029'))
}

function cspMeta(csp: string) {
  return `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">`
}

/**
 * HTML with the CSP `<meta>` as the first child of `<head>` (created when missing), keeping
 * `<!doctype>` first so the page does not fall into quirks mode. A `<meta>` CSP only applies to
 * what comes after it, so it must precede any script of the document.
 */
export function isolateHtml(html: string, csp: string = DEFAULT_CSP) {
  const meta = cspMeta(csp)
  const head = /<head\b[^>]*>/i.exec(html)
  if (head) {
    const at = head.index + head[0].length
    return `${html.slice(0, at)}${meta}${html.slice(at)}`
  }
  const root = /<html\b[^>]*>/i.exec(html)
  if (root) {
    const at = root.index + root[0].length
    return `${html.slice(0, at)}<head>${meta}</head>${html.slice(at)}`
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)
  const at = doctype ? doctype[0].length : 0
  return `${html.slice(0, at)}<head>${meta}</head>${html.slice(at)}`
}

const PREFIX = /^[a-z][a-z0-9]{0,15}$/

/** Marks every head tag of `baseHead` so `serialize` can remove it. */
function markBaseHead(html: string, marker: string) {
  return html.replace(
    /<(link|style|meta|script|base|noscript|template|title)\b/gi,
    (tag) => `${tag} ${marker}`,
  )
}

/**
 * HTML ready for an artboard iframe's `srcdoc`: the CSP and, right after it, the bridge and the
 * base head/CSS. Mount it in `<iframe sandbox="allow-scripts" srcdoc="…">` (never add
 * `allow-same-origin`) and talk to it through {@link ArtboardChannel}.
 *
 * ```ts
 * iframe.sandbox.value = 'allow-scripts'
 * iframe.srcdoc = createArtboardSrcDoc(html, { origin: location.origin })
 * ```
 */
export function createArtboardSrcDoc(html: string, config: ArtboardBridgeConfig): string {
  const prefix = config.attributePrefix ?? DEFAULT_ATTRIBUTE_PREFIX
  if (!PREFIX.test(prefix)) throw new Error(`Invalid attributePrefix: ${prefix}`)
  const names = artboardAttributes(prefix)
  const csp = config.csp ?? DEFAULT_CSP
  const colors = {
    ...DEFAULT_COLORS,
    ...config.colors,
    preview: { ...DEFAULT_COLORS.preview, ...config.colors?.preview },
  }
  const mobileMedia =
    config.mobileMedia && !/[{}<;]/.test(config.mobileMedia)
      ? config.mobileMedia
      : DEFAULT_MOBILE_MEDIA
  const icons = config.iconSheet
  const iconsLoaded = icons ? (icons.detect ? icons.detect(html) : !icons.selector) : false
  const regenerate = config.regenerateOnDuplicate
  const bridgeConfig = {
    origin: bridgeTargetOrigin(config.origin),
    mode: config.mode ?? 'canvas',
    viewportHeight: config.viewportHeight ?? 900,
    scroll: config.scroll === true,
    kinds: config.kinds ?? [],
    prefix,
    csp,
    maxHtmlBytes: config.maxHtmlBytes ?? DEFAULT_MAX_HTML_BYTES,
    maxInsertHtml: config.maxInsertHtml ?? DEFAULT_MAX_INSERT_HTML,
    commentCursor: commentCursor(colors.comment),
    previewTheme: colors.preview,
    iconSheet: icons
      ? { href: icons.href, selector: icons.selector ?? null, loaded: iconsLoaded }
      : null,
    structure: {
      section: config.structure?.section ?? `section, [${names.section}]`,
      row: config.structure?.row ?? `[${names.row}]`,
      column: config.structure?.column ?? `[${names.column}]`,
    },
    regenerate: regenerate instanceof RegExp ? regenerate.source : (regenerate ?? null),
    mobileMedia,
  }
  const script = `<script ${names.bridge}>${BRIDGE_SOURCE.replace('__CONFIG__', () =>
    scriptJson(bridgeConfig),
  )}</script>`
  const iconLink =
    icons && iconsLoaded
      ? `<link rel="stylesheet" href="${escapeAttribute(icons.href)}" ${names.base}>`
      : ''
  const baseHead = config.baseHead ? markBaseHead(config.baseHead, names.base) : ''
  const baseCss = config.baseCss
    ? `<style ${names.base}>${config.baseCss.replace(/<\/style/gi, '<\\/style')}</style>`
    : ''
  const isolated = isolateHtml(html, csp)
  const meta = cspMeta(csp)
  const at = isolated.indexOf(meta)
  const injected = `${script}${iconLink}${baseHead}${baseCss}`
  // `isolateHtml` always adds the meta; the fallback only guards against a change in its format.
  if (at < 0) return `${injected}${isolated}`
  const end = at + meta.length
  return `${isolated.slice(0, end)}${injected}${isolated.slice(end)}`
}

/**
 * The `targetOrigin` the bridge posts to its host with: the host's origin, or `"*"` when it has
 * none a browser takes (`"null"`, the opaque origin of a sandboxed host page, which
 * `postMessage` refuses with a SyntaxError). The message still goes to the parent window only,
 * and the host checks that it comes from its own artboard frame.
 */
export function bridgeTargetOrigin(origin: string | undefined): string {
  return origin && origin !== 'null' ? origin : '*'
}
