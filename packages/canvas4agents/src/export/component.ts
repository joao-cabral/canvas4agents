// An artboard or one of its elements as code to paste in a project: its markup and only the CSS it
// uses (the rules that match it, the variables, the @keyframes and @font-face they name).
import { selectAll } from 'css-select'
import { type ChildNode, type Element, isTag } from 'domhandler'
import { elementAtPath, parseSource, pathRoot, type SourceDocument } from '../agent/source.js'
import { blockEnd, indexOutside, skipToken, splitList } from './css.js'

/** Parts of a selector that depend on a state or name a pseudo-element: ignored to match. */
const STATE =
  /::[\w-]+(\([^)]*\))?|:(hover|focus|focus-visible|focus-within|active|visited|link|any-link|target|checked|disabled|enabled|before|after|first-line|first-letter|placeholder-shown|open)\b/gi

const rangeText = (doc: SourceDocument, node: Element) => {
  const range = doc.rangeOf(node)
  return range ? doc.html.slice(range.start, range.end) : ''
}

function matches(selector: string, roots: ChildNode[], used: Set<Element>): boolean {
  const plain = selector.replace(STATE, '').trim()
  // Only a state or a pseudo-element (`::selection`), or one after a combinator (`.a > :hover`).
  const query = !plain ? '*' : /[>+~]$/.test(plain) ? `${plain} *` : plain
  try {
    return selectAll(query, roots).some((node) => used.has(node as Element))
  } catch {
    // A selector this engine does not know: kept, too much CSS is better than too little.
    return true
  }
}

/** The class of the element around the code: what the page set on itself goes there. */
const ROOT = 'canvas-component'

/** Declarations children inherit: what an ancestor left out still gives the element. */
function inheritedOnly(body: string): string {
  return body
    .split(/;(?![^(]*\))/)
    .filter((part) =>
      /^\s*(--[\w-]+|color|font[\w-]*|line-height|letter-spacing|word-spacing|text-(align|transform|indent|rendering|wrap)|white-space|direction|list-style[\w-]*|-webkit-font-smoothing)\s*:/i.test(
        part,
      ),
    )
    .join(';')
}

/** A selector of the rule as the code needs it: as it is, on the root, or not at all. */
type Kept = { selector: string; inherited?: boolean } | undefined
type Filter = { keep: (selector: string) => Kept; names: Set<string> }

/** The rules of a style sheet that pass, in order; named at-rules pass when `names` has them. */
function filterCss(css: string, filter: Filter): string {
  const out: string[] = []
  for (let index = 0; index < css.length; ) {
    if (/\s/.test(css[index] as string)) {
      index++
      continue
    }
    if (css.startsWith('/*', index)) {
      index = skipToken(css, index)
      continue
    }
    const open = indexOutside(css, '{', index)
    const semicolon = indexOutside(css, ';', index)
    if (css[index] === '@' && semicolon >= 0 && (open < 0 || semicolon < open)) {
      // `@import`, `@layer a, b;`, `@charset` (which only counts at the start of a file).
      const statement = css.slice(index, semicolon + 1)
      if (!/^@charset/i.test(statement)) out.push(statement)
      index = semicolon + 1
      continue
    }
    if (open < 0) break
    const end = blockEnd(css, open)
    const prelude = css.slice(index, open).trim()
    const body = css.slice(open + 1, end)
    index = end + 1
    const rule = /^@([\w-]+)\s*(.*)$/s.exec(prelude)
    if (!rule) {
      const kept = splitList(prelude).flatMap((selector) => filter.keep(selector) ?? [])
      for (const inherited of [false, true]) {
        const own = kept.filter((entry) => Boolean(entry.inherited) === inherited)
        const text = inherited ? inheritedOnly(body) : body
        const selectors = [...new Set(own.map((entry) => entry.selector))]
        if (selectors.length && text.trim()) out.push(`${selectors.join(', ')} {${text}}`)
      }
      continue
    }
    const name = (rule[1] as string).toLowerCase()
    if (['media', 'supports', 'layer', 'container', 'scope'].includes(name)) {
      const inner = filterCss(body, filter)
      if (inner) out.push(`${prelude} {\n${inner.replace(/^(?=.)/gm, '  ')}\n}`)
    } else if (/keyframes$/.test(name)) {
      if (filter.names.has((rule[2] as string).trim().replace(/^["']|["']$/g, ''))) {
        out.push(`${prelude} {${body}}`)
      }
    } else if (name === 'font-face') {
      const family = /font-family\s*:\s*["']?([^;"']+)/i.exec(body)?.[1]?.trim()
      if (family && filter.names.has(family)) out.push(`${prelude} {${body}}`)
    } else if (name === 'property') {
      out.push(`${prelude} {${body}}`)
    }
  }
  return out.join('\n')
}

/** Names of animations and fonts the CSS may use: every word and quoted text of a value. */
function namesIn(text: string): Set<string> {
  const names = new Set<string>()
  for (const [, value = ''] of text.matchAll(
    /(?:animation(?:-name)?|font(?:-family)?|--[\w-]+)\s*:\s*([^;}]+)/gi,
  )) {
    for (const word of value.match(/[\w-]+/g) ?? []) names.add(word)
    for (const part of value.split(',')) names.add(part.trim().replace(/^["']|["']$/g, ''))
  }
  return names
}

/**
 * The code of the element at `path` (the whole page without one): a `<style>` with the CSS it
 * uses and its markup, in a `<div class="canvas-component">` that takes what the page set for
 * everything (`:root`, `body`, `*`), so pasting it does not restyle the project around it. The ancestors come along, without their boxes, only when a rule needs them
 * (`.hero h1`). `undefined` when there is no such element.
 *
 * What a script adds (a Tailwind CDN, classes set at run time) is not in it.
 */
export function componentCode(html: string, path?: string): string | undefined {
  const doc = parseSource(html)
  const root = doc.root.children
  const scope = pathRoot(doc)
  const element = path ? elementAtPath(doc, path) : undefined
  if (path && !element) return undefined
  const tops = (element ? [element] : scope.children.filter(isTag)).filter(
    (node) => !['style', 'link', 'script'].includes(node.name),
  )
  const inside = selectAll('*', tops) as Element[]
  const ancestors: Element[] = []
  for (let node = element?.parent; node && isTag(node as ChildNode); node = node.parent) {
    ancestors.push(node as Element)
  }
  const wrappers = ancestors.filter((node) => !['html', 'body'].includes(node.name))
  const own = new Set<Element>([...tops, ...inside])
  const css = (selectAll('style', root) as Element[])
    .map((node) => {
      const range = doc.rangeOf(node)
      return range ? doc.html.slice(range.contentStart, range.contentEnd) : ''
    })
    .join('\n')
  const markup = tops.map((node) => rangeText(doc, node)).join('\n')

  // A rule that reaches the element only through an ancestor needs that ancestor.
  const alone = parseSource(markup)
  const aloneUsed = new Set(selectAll('*', alone.root.children) as Element[])
  let needsAncestors = false
  filterCss(css, {
    names: new Set(),
    keep: (selector) => {
      if (
        /[\s>+~]/.test(selector.trim()) &&
        !/^(:root|html|body)\b/.test(selector.trim()) &&
        matches(selector, root, own) &&
        !matches(selector, alone.root.children, aloneUsed)
      ) {
        needsAncestors = true
      }
      return undefined
    },
  })
  const outer = new Set(wrappers)
  const keep = (given: string): Kept => {
    const selector = given.trim()
    if (/^\*(::?[\w-]+)?$/.test(selector)) {
      // `:where` weighs nothing, as `*` does: an `h1` rule still wins over it.
      return { selector: `:where(.${ROOT})${selector.slice(1)}, :where(.${ROOT}) ${selector}` }
    }
    const page = /^(:root|html|body)((?:[.#:[][^\s>+~]*)?)$/.exec(selector)
    if (page) {
      if (page[1] !== ':root' && !selectAll(selector.replace(STATE, ''), root).length)
        return undefined
      return element ? { selector: `.${ROOT}`, inherited: true } : { selector: `.${ROOT}` }
    }
    const nested = selector.replace(
      /^(?:(?::root|html|body)(?:[.#:[][^\s>+~]*)?\s*[\s>]\s*)+/,
      `.${ROOT} `,
    )
    if (matches(selector, root, own)) return { selector: nested }
    if (!matches(selector, root, outer)) return undefined
    return needsAncestors ? { selector: nested } : { selector: `.${ROOT}`, inherited: true }
  }
  const first = filterCss(css, { keep, names: new Set() })
  const kept = filterCss(css, { keep, names: namesIn(`${first}\n${markup}`) })
  const tagOf = (node: Element) => {
    const range = doc.rangeOf(node)
    const tag = range ? doc.html.slice(range.start, range.tagEnd + 1) : `<${node.name}>`
    return tag
      .replace(/\sstyle\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, '')
      .replace(/\s*\/?>$/, ' style="display:contents">')
  }
  const around = needsAncestors ? wrappers : []
  const links = (selectAll('link', root) as Element[])
    .filter((node) => /\bstylesheet\b/i.test(node.attribs.rel ?? ''))
    .map((node) => rangeText(doc, node))
  return [
    ...links,
    ...(kept ? [`<style>\n${kept}\n</style>`] : []),
    `<div class="${ROOT}">`,
    ...[...around].reverse().map(tagOf),
    markup,
    ...around.map((node) => `</${node.name}>`),
    '</div>',
    '',
  ].join('\n')
}
