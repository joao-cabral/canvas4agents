/**
 * The page's background color read from its HTML, without loading it: what an artboard shows while
 * there is no image of it yet. An approximation (`<style>` rules of `html`, `body` and `:root`, with
 * their variables; the first color of a gradient): white when there is none, as the browser's own.
 */
export function pageBackground(html: string): string {
  const css = topLevelRules(
    [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join('\n'),
  )
  const variables = new Map<string, string>()
  const found: Record<'html' | 'body', string | undefined> = { html: undefined, body: undefined }
  const read = (declarations: string, selectors: readonly string[]) => {
    for (const part of declarations.split(';')) {
      const at = part.indexOf(':')
      if (at < 0) continue
      const name = part.slice(0, at).trim()
      const value = part
        .slice(at + 1)
        .replace(/!important/i, '')
        .trim()
      if (name.startsWith('--')) variables.set(name, value)
      else if (/^background(-color)?$/i.test(name)) {
        if (selectors.includes('body')) found.body = value
        if (selectors.includes('html') || selectors.includes(':root')) found.html = value
      }
    }
  }
  for (const [, selector = '', declarations = ''] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = selector.split(',').map((item) => item.trim().toLowerCase())
    if (selectors.some((item) => item === 'body' || item === 'html' || item === ':root')) {
      read(declarations, selectors)
    }
  }
  for (const tag of ['html', 'body'] as const) {
    const style = new RegExp(`<${tag}\\b[^>]*\\sstyle="([^"]*)"`, 'i').exec(html)?.[1]
    if (style) read(style, [tag])
  }
  return colorIn(found.body, variables) ?? colorIn(found.html, variables) ?? '#ffffff'
}

/** The CSS without comments and at-rules with a block (`@media`: another screen's background). */
function topLevelRules(css: string): string {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let out = ''
  let at = 0
  while (at < text.length) {
    const rule = text.indexOf('@', at)
    if (rule < 0) return out + text.slice(at)
    out += text.slice(at, rule)
    const open = text.indexOf('{', rule)
    const end = text.indexOf(';', rule)
    if (end >= 0 && (open < 0 || end < open)) {
      at = end + 1
      continue
    }
    if (open < 0) return out
    let depth = 1
    at = open + 1
    while (at < text.length && depth) {
      if (text[at] === '{') depth++
      else if (text[at] === '}') depth--
      at++
    }
  }
  return out
}

const COLOR =
  /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color)a?\([^()]*\)|\b[a-z]+\b/gi

function colorIn(value: string | undefined, variables: ReadonlyMap<string, string>) {
  if (!value) return undefined
  let text = value
  for (let depth = 0; depth < 5 && text.includes('var('); depth++) {
    text = text.replace(
      /var\(\s*(--[\w-]+)\s*(?:,\s*((?:[^()]|\([^()]*\))*))?\)/g,
      (_, name: string, fallback?: string) => variables.get(name) ?? fallback ?? '',
    )
  }
  return text
    .replace(/url\([^)]*\)/gi, '')
    .match(COLOR)
    ?.find((color) => isColor(color))
}

const NOT_COLORS = /^(transparent|currentcolor|inherit|initial|unset|revert|none)$/i

function isColor(color: string) {
  if (NOT_COLORS.test(color)) return false
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    return CSS.supports('color', color)
  }
  return /^(#|rgb|hsl)/i.test(color)
}
