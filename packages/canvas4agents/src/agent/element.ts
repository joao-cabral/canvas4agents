import { type ChildNode, type Element, isTag } from 'domhandler'
import { elementAtPath, elementChildren, parseSource, pathRoot } from './source.js'

/** Largest element HTML {@link elementAt} returns (what a chat note carries). */
export const ELEMENT_HTML_LIMIT = 4000

/**
 * The element at `path` (child indexes from `<body>`, as the canvas and `describe` number them;
 * `''` is the body) as written in the source, with a CSS selector for it. The HTML is cut at
 * `limit` characters.
 */
export function elementAt(
  html: string,
  path: string,
  limit = ELEMENT_HTML_LIMIT,
): { html: string; selector: string; tag: string } | undefined {
  const doc = parseSource(html)
  const root = pathRoot(doc)
  if (!path) {
    const body = isTag(root as ChildNode) ? (root as Element) : undefined
    return {
      html: body ? sourceOf(doc.html, doc.rangeOf(body)).slice(0, limit) : html.slice(0, limit),
      selector: 'body',
      tag: 'body',
    }
  }
  const element = elementAtPath(doc, path)
  if (!element) return undefined
  return {
    html: sourceOf(doc.html, doc.rangeOf(element)).slice(0, limit),
    selector: selectorOf(element, root),
    tag: element.name,
  }
}

function sourceOf(html: string, range: { start: number; end: number } | undefined) {
  return range ? html.slice(range.start, range.end) : ''
}

/** `#id`, or `tag` / `tag:nth-of-type(n)` steps up to the body, joined with ` > `. */
function selectorOf(start: Element, root: { children: ChildNode[] }): string {
  const parts: string[] = []
  for (let element: Element | undefined = start; element; ) {
    const id = element.attribs.id
    if (id) {
      parts.unshift(`#${escapeIdentifier(id)}`)
      break
    }
    const parent = element.parent
    const siblings =
      parent && isTag(parent as ChildNode)
        ? elementChildren(parent as Element)
        : elementChildren(root)
    const same = siblings.filter((sibling) => sibling.name === element?.name)
    parts.unshift(
      same.length > 1 ? `${element.name}:nth-of-type(${same.indexOf(element) + 1})` : element.name,
    )
    if (!parent || !isTag(parent as ChildNode) || (parent as Element).name === 'body') break
    element = parent as Element
  }
  return parts.join(' > ')
}

/** CSS.escape for an identifier, without the DOM. */
function escapeIdentifier(value: string): string {
  return value.replace(/^-?\d|[^\w-]/g, (match) => {
    const code = match.codePointAt(match.length - 1) ?? 0
    return match.length > 1 || /\d/.test(match)
      ? `${match.length > 1 ? match[0] : ''}\\${code.toString(16)} `
      : `\\${match}`
  })
}
