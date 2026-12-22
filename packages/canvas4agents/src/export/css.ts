// CSS text, rewritten so a page renders the same inside an SVG image: there, media queries and
// viewport units measure the image, not the artboard's screen, and nothing loads from the
// network. So the queries are decided for the artboard's screen, viewport units become px,
// `:root` points at the copy's <html>, and url()s become data: URLs (see `svg.ts`).

/** The screen the page was laid out on: the artboard's width and the canvas's screen height. */
export type ExportViewport = { width: number; height: number }

/** Index just past the comment or string starting at `at`, or `at` when there is none. */
export function skipToken(css: string, at: number): number {
  const char = css[at]
  if (char === '/' && css[at + 1] === '*') {
    const end = css.indexOf('*/', at + 2)
    return end < 0 ? css.length : end + 2
  }
  if (char === '"' || char === "'") {
    let index = at + 1
    while (index < css.length && css[index] !== char) {
      if (css[index] === '\\') index++
      else if (css[index] === '\n') break
      index++
    }
    return Math.min(css.length, index + 1)
  }
  return at
}

/** Index of the `}` closing the block whose `{` is at `open` (or the end of the text). */
export function blockEnd(css: string, open: number): number {
  let depth = 0
  for (let index = open; index < css.length; ) {
    const skipped = skipToken(css, index)
    if (skipped !== index) {
      index = skipped
      continue
    }
    const char = css[index]
    if (char === '{') depth++
    else if (char === '}' && --depth === 0) return index
    index++
  }
  return css.length
}

/** Index of the next `char` outside strings and comments, or -1. */
export function indexOutside(css: string, char: string, from: number): number {
  for (let index = from; index < css.length; ) {
    const skipped = skipToken(css, index)
    if (skipped !== index) {
      index = skipped
      continue
    }
    if (css[index] === char) return index
    index++
  }
  return -1
}

/** Splits at top-level commas (not inside parentheses). */
export function splitList(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '(') depth++
    else if (char === ')') depth--
    else if (char === ',' && depth === 0) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts.map((part) => part.trim()).filter(Boolean)
}

const ROOT_FONT_PX = 16

/** A length, resolution or ratio as a number (px, dppx, width/height), or undefined. */
function value(text: string): number | undefined {
  const raw = text.trim().toLowerCase()
  const ratio = /^(\d*\.?\d+)\s*\/\s*(\d*\.?\d+)$/.exec(raw)
  if (ratio) return Number(ratio[1]) / Number(ratio[2])
  const match = /^(-?\d*\.?\d+)(px|em|rem|dppx|x|dpi|dpcm|)$/.exec(raw)
  if (!match) return undefined
  const amount = Number(match[1])
  switch (match[2]) {
    case 'em':
    case 'rem':
      return amount * ROOT_FONT_PX
    case 'dpi':
      return amount / 96
    case 'dpcm':
      return (amount * 2.54) / 96
    default:
      return amount
  }
}

type Verdict = boolean | undefined

/** One media feature for the export: a desktop browser, light, fine pointer, 1 dppx. */
function feature(given: string, raw: string | undefined, viewport: ExportViewport): Verdict {
  const name = given.replace(/^-webkit-(min|max)-/, '$1-')
  const keyword = raw?.trim().toLowerCase()
  const mode = name.startsWith('min-') ? 'min' : name.startsWith('max-') ? 'max' : 'eq'
  const base = mode === 'eq' ? name : name.slice(4)
  const numeric = (actual: number): Verdict => {
    if (raw === undefined) return actual > 0
    const expected = value(raw)
    if (expected === undefined) return undefined
    return mode === 'min'
      ? actual >= expected
      : mode === 'max'
        ? actual <= expected
        : actual === expected
  }
  switch (base) {
    case 'width':
    case 'device-width':
      return numeric(viewport.width)
    case 'height':
    case 'device-height':
      return numeric(viewport.height)
    case 'aspect-ratio':
    case 'device-aspect-ratio':
      return numeric(viewport.width / viewport.height)
    case 'resolution':
    case '-webkit-device-pixel-ratio':
    case 'device-pixel-ratio':
      return numeric(1)
    case 'orientation':
      return keyword === undefined
        ? true
        : keyword === (viewport.height >= viewport.width ? 'portrait' : 'landscape')
    case 'prefers-color-scheme':
      return keyword === undefined ? true : keyword === 'light'
    case 'prefers-reduced-motion':
    case 'prefers-reduced-transparency':
    case 'prefers-contrast':
    case 'prefers-reduced-data':
      return keyword === undefined ? false : keyword === 'no-preference'
    case 'forced-colors':
    case 'inverted-colors':
      return keyword === undefined ? false : keyword === 'none'
    case 'hover':
    case 'any-hover':
      return keyword === undefined ? true : keyword === 'hover'
    case 'pointer':
    case 'any-pointer':
      return keyword === undefined ? true : keyword === 'fine'
    case 'color':
      return raw === undefined ? true : numeric(8)
    case 'monochrome':
      return raw === undefined ? false : numeric(0)
    case 'display-mode':
      return keyword === undefined ? true : keyword === 'browser'
    case 'scripting':
      return keyword === undefined ? true : keyword === 'enabled'
    case 'update':
      return keyword === undefined ? true : keyword === 'fast'
    case 'grid':
      return keyword === undefined ? false : keyword === '0'
    default:
      return undefined
  }
}

const COMPARE = /^(.+?)\s*(<=|>=|<|>|=)\s*(.+?)(?:\s*(<=|>=|<|>|=)\s*(.+))?$/

function compare(left: number, operator: string, right: number) {
  return operator === '<'
    ? left < right
    : operator === '<='
      ? left <= right
      : operator === '>'
        ? left > right
        : operator === '>='
          ? left >= right
          : left === right
}

/** `(…)`: a feature, a range (`width >= 600px`) or a nested condition. */
function parenthesized(inner: string, viewport: ExportViewport): Verdict {
  const text = inner.trim()
  if (text.startsWith('(')) return condition(text, viewport)
  const colon = text.indexOf(':')
  if (colon >= 0) {
    return feature(text.slice(0, colon).trim().toLowerCase(), text.slice(colon + 1), viewport)
  }
  const range = COMPARE.exec(text)
  if (range) {
    const [, a, op1, b, op2, c] = range as unknown as string[]
    const sizes: Record<string, number> = {
      width: viewport.width,
      height: viewport.height,
      'aspect-ratio': viewport.width / viewport.height,
      resolution: 1,
    }
    const named = (part: string | undefined) => sizes[(part ?? '').trim().toLowerCase()]
    if (op2 && c !== undefined) {
      const actual = named(b)
      const low = value(a as string)
      const high = value(c)
      if (actual === undefined || low === undefined || high === undefined) return undefined
      return compare(low, op1 as string, actual) && compare(actual, op2, high)
    }
    const leftName = named(a)
    if (leftName !== undefined) {
      const right = value(b as string)
      return right === undefined ? undefined : compare(leftName, op1 as string, right)
    }
    const rightName = named(b)
    const left = value(a as string)
    return rightName === undefined || left === undefined
      ? undefined
      : compare(left, op1 as string, rightName)
  }
  return feature(text.toLowerCase(), undefined, viewport)
}

/** A condition: `(a) and (b)`, `(a) or (b)`, `not (a)`. */
function condition(text: string, viewport: ExportViewport): Verdict {
  const parts: { word: string; verdict: Verdict }[] = []
  let word = 'and'
  let negate = false
  for (let index = 0; index < text.length; ) {
    const char = text[index] as string
    if (/\s/.test(char)) {
      index++
      continue
    }
    if (char === '(') {
      let depth = 0
      let end = index
      for (; end < text.length; end++) {
        if (text[end] === '(') depth++
        else if (text[end] === ')' && --depth === 0) break
      }
      let verdict = parenthesized(text.slice(index + 1, end), viewport)
      if (negate && verdict !== undefined) verdict = !verdict
      parts.push({ word, verdict })
      negate = false
      index = end + 1
      continue
    }
    const token = /^[a-z-]+/i.exec(text.slice(index))?.[0]?.toLowerCase()
    if (!token) return undefined
    if (token === 'not') negate = true
    else if (token === 'and' || token === 'or') word = token
    else {
      // A media type (`screen`, `print`) in a condition list.
      const verdict = token === 'all' || token === 'screen'
      if (token !== 'only') parts.push({ word, verdict: negate ? !verdict : verdict })
      negate = false
    }
    index += token.length
  }
  if (!parts.length) return undefined
  let result: Verdict = parts[0]?.verdict
  for (const part of parts.slice(1)) {
    if (part.word === 'or') {
      result =
        result === true || part.verdict === true
          ? true
          : result === undefined || part.verdict === undefined
            ? undefined
            : false
    } else {
      result =
        result === false || part.verdict === false
          ? false
          : result === undefined || part.verdict === undefined
            ? undefined
            : true
    }
  }
  return result
}

/**
 * Whether a media query list holds on the export's screen; `undefined` when it uses something
 * this does not know (the rule is then kept with its query).
 */
export function mediaMatches(query: string, viewport: ExportViewport): Verdict {
  const queries = splitList(query)
  if (!queries.length) return true
  let unknown = false
  for (const one of queries) {
    // `not screen and (…)` negates the whole query; `not (…)` only its condition.
    const whole = /^not\s+(?=[a-z])/i.exec(one)
    const inner = condition(whole ? one.slice(whole[0].length) : one, viewport)
    const verdict = whole && inner !== undefined ? !inner : inner
    if (verdict === true) return true
    if (verdict === undefined) unknown = true
  }
  return unknown ? undefined : false
}

/**
 * `@media` blocks decided for the export's screen: the rules of a matching block stay (without
 * the block), the others go; a query this cannot decide keeps its block. Comments are dropped.
 */
export function resolveMedia(css: string, viewport: ExportViewport): string {
  let out = ''
  for (let index = 0; index < css.length; ) {
    if (css[index] === '/' && css[index + 1] === '*') {
      index = skipToken(css, index)
      continue
    }
    const skipped = skipToken(css, index)
    if (skipped !== index) {
      out += css.slice(index, skipped)
      index = skipped
      continue
    }
    if (css[index] === '@' && css.slice(index, index + 6).toLowerCase() === '@media') {
      const open = indexOutside(css, '{', index)
      if (open < 0) break
      const end = blockEnd(css, open)
      const prelude = css.slice(index + 6, open)
      const inner = resolveMedia(css.slice(open + 1, end), viewport)
      const verdict = mediaMatches(prelude, viewport)
      if (verdict === true) out += inner
      else if (verdict === undefined) out += `@media${prelude}{${inner}}`
      index = end + 1
      continue
    }
    out += css[index]
    index++
  }
  return out
}

const VIEWPORT_UNIT =
  /(?<![\w.-])(-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?)(vw|vh|vmin|vmax|[sld]v(?:w|h|min|max)|vi|vb)\b/gi

/** Viewport units in declarations (`width: 50vw; height: 100dvh`) as px on the export's screen. */
export function pinDeclarations(text: string, viewport: ExportViewport): string {
  let out = ''
  let from = 0
  const flush = (until: number) => {
    out += text
      .slice(from, until)
      .replace(VIEWPORT_UNIT, (_match, amount: string, unit: string) => {
        const kind = unit.toLowerCase().replace(/^[sld](?=v)/, '')
        const size =
          kind === 'vw' || kind === 'vi'
            ? viewport.width
            : kind === 'vh' || kind === 'vb'
              ? viewport.height
              : kind === 'vmin'
                ? Math.min(viewport.width, viewport.height)
                : Math.max(viewport.width, viewport.height)
        return `${Math.round(Number(amount) * size * 100) / 10000}px`
      })
  }
  for (let index = 0; index < text.length; ) {
    // Strings and url(…) stay as written.
    const lower = text.slice(index, index + 4).toLowerCase()
    const skipped =
      lower === 'url('
        ? Math.max(index + 4, indexOutside(text, ')', index + 4) + 1)
        : skipToken(text, index)
    if (skipped !== index) {
      flush(index)
      out += text.slice(index, skipped)
      index = from = skipped
      continue
    }
    index++
  }
  flush(text.length)
  return out
}

/**
 * Viewport units as px in a style sheet's declarations; selectors (such as Tailwind's
 * `.h-\[100vh\]`) stay as they are.
 */
export function pinViewportUnits(css: string, viewport: ExportViewport): string {
  let out = ''
  let start = 0
  for (let index = 0; index < css.length; ) {
    const skipped = skipToken(css, index)
    if (skipped !== index) {
      index = skipped
      continue
    }
    const char = css[index]
    if (char === '{' || char === '}' || char === ';') {
      const segment = css.slice(start, index)
      // Text before `{` is a selector or an at-rule's prelude; before `;` or `}`, declarations.
      out += char === '{' ? segment : pinDeclarations(segment, viewport)
      out += char
      start = index + 1
    }
    index++
  }
  return out + css.slice(start)
}

/** `:root` as the copy's `<html>` class: inside an SVG image, `:root` is the `<svg>`. */
export function replaceRoot(css: string, rootClass: string): string {
  return css.replace(/:root\b/g, `.${rootClass}`)
}

/** The code points of a `unicode-range` value, as [first, last] pairs. */
function unicodeRanges(text: string): [number, number][] {
  return splitList(text).flatMap((part) => {
    const match = /^u\+([0-9a-f?]{1,6})(?:-([0-9a-f]{1,6}))?$/i.exec(part.trim())
    if (!match) return []
    const [, first = '', last] = match
    if (first.includes('?')) {
      return [
        [
          Number.parseInt(first.replace(/\?/g, '0'), 16),
          Number.parseInt(first.replace(/\?/g, 'f'), 16),
        ],
      ]
    }
    const low = Number.parseInt(first, 16)
    return [[low, last ? Number.parseInt(last, 16) : low]]
  })
}

/**
 * Drops the `@font-face` rules whose `unicode-range` covers none of the characters the page shows
 * (a web font service lists one per script: Cyrillic, Greek, Vietnamese…), so the export does not
 * download and embed fonts it never draws.
 */
export function dropUnusedFontFaces(css: string, text: string): string {
  const used = new Set<number>()
  for (const char of text) used.add(char.codePointAt(0) as number)
  // Spaces and digits are always drawn somewhere (list markers, counters).
  for (const char of ' 0123456789') used.add(char.codePointAt(0) as number)
  let out = ''
  let from = 0
  for (let index = 0; index < css.length; ) {
    const skipped = skipToken(css, index)
    if (skipped !== index) {
      index = skipped
      continue
    }
    if (css[index] === '@' && css.slice(index, index + 10).toLowerCase() === '@font-face') {
      const open = indexOutside(css, '{', index)
      if (open < 0) break
      const end = blockEnd(css, open)
      const body = css.slice(open + 1, end)
      const range = /unicode-range\s*:\s*([^;}]+)/i.exec(body)?.[1]
      if (range) {
        const ranges = unicodeRanges(range)
        const needed =
          !ranges.length ||
          [...used].some((code) => ranges.some(([low, high]) => code >= low && code <= high))
        if (!needed) {
          out += css.slice(from, index)
          from = end + 1
        }
      }
      index = end + 1
      continue
    }
    index++
  }
  return out + css.slice(from)
}

/** Where each `url(…)` of the text is, with its value unquoted. */
export function cssUrls(css: string): { start: number; end: number; url: string }[] {
  const found: { start: number; end: number; url: string }[] = []
  for (let index = 0; index < css.length; ) {
    const lower = css.slice(index, index + 4).toLowerCase()
    if (lower === 'url(' && !/[\w-]/.test(css[index - 1] ?? '')) {
      let at = index + 4
      while (/\s/.test(css[at] ?? '')) at++
      const quote = css[at] === '"' || css[at] === "'" ? css[at] : ''
      let end: number
      let url: string
      if (quote) {
        const close = skipToken(css, at)
        url = css.slice(at + 1, close - 1)
        end = css.indexOf(')', close)
      } else {
        end = css.indexOf(')', at)
        url = css.slice(at, end < 0 ? css.length : end).trim()
      }
      if (end < 0) break
      found.push({ start: index, end: end + 1, url: url.replace(/\\(.)/g, '$1') })
      index = end + 1
      continue
    }
    const skipped = skipToken(css, index)
    index = skipped !== index ? skipped : index + 1
  }
  return found
}

/**
 * Replaces each `url(…)` with what `replace` gives for its absolute address (resolved against
 * `base`); `undefined` keeps it.
 */
export async function replaceCssUrls(
  css: string,
  base: string | undefined,
  replace: (url: string) => Promise<string | undefined>,
): Promise<string> {
  let out = ''
  let from = 0
  for (const found of cssUrls(css)) {
    out += css.slice(from, found.start)
    from = found.end
    const absolute = absoluteUrl(found.url, base)
    const next = absolute ? await replace(absolute) : undefined
    out += next ? `url("${next}")` : css.slice(found.start, found.end)
  }
  return out + css.slice(from)
}

/** The address of `url` against `base`; `undefined` for one that cannot be fetched. */
export function absoluteUrl(url: string, base?: string): string | undefined {
  if (/^data:/i.test(url)) return undefined
  try {
    const absolute = new URL(url, base && /^https?:/i.test(base) ? base : undefined)
    return absolute.protocol === 'https:' || absolute.protocol === 'http:'
      ? absolute.href
      : undefined
  } catch {
    return undefined
  }
}

const IMPORT = /@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)\s*([^;]*);/gi

/**
 * `@import`s replaced with the sheet they import (fetched with `load`, at most `depth` deep), in
 * a `@media` block when the import names a query.
 */
export async function expandImports(
  css: string,
  base: string | undefined,
  load: (url: string) => Promise<string | undefined>,
  depth = 3,
): Promise<string> {
  const imports = [...css.matchAll(IMPORT)]
  if (!imports.length) return css
  let out = ''
  let from = 0
  for (const match of imports) {
    const at = match.index ?? 0
    out += css.slice(from, at)
    from = at + match[0].length
    const url = absoluteUrl(match[2] ?? match[4] ?? '', base)
    const text = url && depth > 0 ? await load(url) : undefined
    if (text === undefined) {
      out += match[0]
      continue
    }
    const nested = await expandImports(text, url, load, depth - 1)
    const inlined = await replaceCssUrls(nested, url, async (target) => target)
    const media = (match[5] ?? '')
      .replace(/\b(layer|supports)\([^)]*\)/gi, '')
      .replace(/\blayer\b/gi, '')
      .trim()
    out += media ? `@media ${media}{${inlined}}` : inlined
  }
  return out + css.slice(from)
}
