// One element of an artboard as a page of its own, from the artboard's source: the page's head
// (its styles, fonts and scripts such as a Tailwind CDN) and the element as written, inside its
// ancestors kept as `display: contents` wrappers, so selectors such as `.hero h1` still match and
// inherited text styles still apply while the ancestors' boxes (padding, grid, background) go.
import { type ChildNode, type Element, isTag } from 'domhandler'
import { elementAtPath, parseSource, pathRoot, type SourceDocument } from '../agent/source.js'

function rangeText(doc: SourceDocument, element: Element): string {
  const range = doc.rangeOf(element)
  return range ? doc.html.slice(range.start, range.end) : ''
}

/** The source of a start tag (`<div class="x">`), as written. */
function startTag(doc: SourceDocument, element: Element): string {
  const range = doc.rangeOf(element)
  return range && !range.synthetic ? doc.html.slice(range.start, range.tagEnd + 1) : ''
}

/** The start tag with `style` set to `display: contents` (its own style dropped). */
function wrapperTag(doc: SourceDocument, element: Element): string {
  const tag = startTag(doc, element) || `<${element.name}>`
  const withoutStyle = tag.replace(/\sstyle\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i, '')
  return withoutStyle.replace(/\s*\/?>$/, ' style="display:contents">')
}

function find(nodes: ChildNode[], name: string): Element | undefined {
  for (const node of nodes) {
    if (!isTag(node)) continue
    if (node.name === name) return node
    const found = find(node.children, name)
    if (found) return found
  }
  return undefined
}

/** Every element named `names` under `nodes`, leaving out those inside `skip`. */
function collect(nodes: ChildNode[], names: Set<string>, skip: Element, out: Element[] = []) {
  for (const node of nodes) {
    if (!isTag(node) || node === skip) continue
    if (names.has(node.name)) out.push(node)
    else collect(node.children, names, skip, out)
  }
  return out
}

/**
 * A standalone HTML document of the element at `path` (child indexes from `<body>`, as the canvas
 * and canvas_describe number them): the artboard's `<head>` as written, the `<style>` sheets,
 * style sheet links and external scripts found elsewhere in the body, and the element inside its
 * ancestors (as `display: contents` wrappers). `undefined` when there is no such element.
 *
 * What it cannot keep: the ancestors' boxes (a dark section's background behind a light card),
 * inline scripts outside the element, and selectors that need siblings (`h2 + p`).
 */
export function elementDocument(html: string, path: string): string | undefined {
  const doc = parseSource(html)
  const element = path ? elementAtPath(doc, path) : undefined
  if (!element) return undefined
  const root = doc.root.children
  const htmlElement = find(root, 'html')
  const head = find(root, 'head')
  const body = find(root, 'body')
  const scope = pathRoot(doc)
  const headSource = head
    ? (() => {
        const range = doc.rangeOf(head)
        return range && !range.synthetic && !range.empty
          ? doc.html.slice(range.contentStart, range.contentEnd)
          : head.children.map((child) => (isTag(child) ? rangeText(doc, child) : '')).join('')
      })()
    : ''
  // Sheets and external scripts outside <head> (and outside the element, which carries its own).
  const extra = collect(scope.children, new Set(['style', 'link', 'script']), element)
    .filter(
      (node) =>
        node.name === 'style' ||
        (node.name === 'link' && /\bstylesheet\b/i.test(node.attribs.rel ?? '')) ||
        (node.name === 'script' && Boolean(node.attribs.src)),
    )
    .map((node) => rangeText(doc, node))
    .join('\n')
  let open = ''
  let close = ''
  for (let node = element.parent; node && isTag(node as ChildNode); node = node.parent) {
    const ancestor = node as Element
    if (ancestor === body || ancestor.name === 'html' || ancestor.name === 'body') break
    open = wrapperTag(doc, ancestor) + open
    close += `</${ancestor.name}>`
  }
  const htmlTag = htmlElement ? startTag(doc, htmlElement) : ''
  const bodyTag = body ? startTag(doc, body) : ''
  const charset = /<meta\s[^>]*charset/i.test(headSource) ? '' : '<meta charset="utf-8">\n'
  return [
    '<!doctype html>',
    htmlTag || '<html>',
    '<head>',
    `${charset}${headSource.trim()}`,
    ...(extra ? [extra] : []),
    '</head>',
    bodyTag || '<body>',
    `${open}${rangeText(doc, element)}${close}`,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}
