import { type ChildNode, type Document, DomHandler, type Element, isTag, isText } from 'domhandler'
import { Parser } from 'htmlparser2'

/**
 * Where an element sits in the source string, so an edit can splice the source instead of
 * serializing a tree: everything outside the touched ranges stays byte for byte.
 *
 * `start` is the `<` of the start tag, `tagEnd` its `>`; `contentStart`..`contentEnd` are the
 * children; `end` is one past the end tag (or past the last child when the end tag is implied).
 */
export type SourceRange = {
  start: number
  tagEnd: number
  contentStart: number
  contentEnd: number
  end: number
  /** Void (`<br>`) or self-closing in SVG/MathML: no content to edit. */
  empty: boolean
  /** Created by the parser without a tag in the source (`</p>` with no `<p>`): not editable. */
  synthetic: boolean
}

export type SourceDocument = {
  html: string
  root: Document
  rangeOf: (element: Element) => SourceRange | undefined
}

/**
 * htmlparser2's own `endIndex` is wrong for implied ends (`<li>a<li>b`) and end tags with
 * spaces (`</div >`), so the ranges are recorded here from the parser's position at each event.
 */
class RangeHandler extends DomHandler {
  readonly ranges = new WeakMap<Element, SourceRange>()
  private source = ''
  private htmlParser: Parser | null = null

  setSource(source: string) {
    this.source = source
  }

  override onparserinit(parser: Parser) {
    this.htmlParser = parser
    super.onparserinit(parser)
  }

  override onopentag(name: string, attribs: Record<string, string>, implied?: boolean) {
    super.onopentag(name, attribs)
    const parser = this.htmlParser
    const element = this.tagStack[this.tagStack.length - 1] as Element | undefined
    if (!parser || !element) return
    const start = parser.startIndex
    const tagEnd = parser.endIndex
    this.ranges.set(element, {
      start,
      tagEnd,
      contentStart: tagEnd + 1,
      contentEnd: tagEnd + 1,
      end: tagEnd + 1,
      empty: false,
      synthetic: Boolean(implied) || this.source[start] !== '<',
    })
  }

  override onclosetag(_name?: string, implied?: boolean) {
    const parser = this.htmlParser
    const element = this.tagStack[this.tagStack.length - 1] as Element | undefined
    const range = element ? this.ranges.get(element) : undefined
    if (parser && range) {
      const at = parser.startIndex
      if (!implied) {
        const close = this.source.startsWith('</', at)
          ? at
          : this.source.lastIndexOf('</', parser.endIndex)
        const gt = this.source.indexOf('>', parser.endIndex)
        range.contentEnd = close
        range.end = gt === -1 ? this.source.length : gt + 1
      } else if (at <= range.tagEnd) {
        range.empty = true
      } else {
        range.contentEnd = at
        range.end = at
      }
    }
    super.onclosetag()
  }
}

export function parseSource(html: string): SourceDocument {
  const handler = new RangeHandler()
  handler.setSource(html)
  const parser = new Parser(handler, { decodeEntities: true })
  parser.end(html)
  return { html, root: handler.root, rangeOf: (element) => handler.ranges.get(element) }
}

/** Element children, as the DOM's `children` counts them (text and comments left out). */
export function elementChildren(node: { children: ChildNode[] }): Element[] {
  return node.children.filter(isTag)
}

function findTag(nodes: ChildNode[], name: string): Element | undefined {
  for (const node of nodes) {
    if (!isTag(node)) continue
    if (node.name === name) return node
    const found = findTag(node.children, name)
    if (found) return found
  }
  return undefined
}

/**
 * The element paths count from: `<body>`, or the document when the source has no `<body>` tag
 * (a fragment), leaving `<head>` out.
 */
export function pathRoot(doc: SourceDocument): { children: ChildNode[] } {
  const body = findTag(doc.root.children, 'body')
  if (body) return body
  const html = findTag(doc.root.children, 'html')
  const scope = html ?? doc.root
  return { children: scope.children.filter((node) => !(isTag(node) && node.name === 'head')) }
}

export const PATH_PATTERN = /^\d{1,5}(\.\d{1,5}){0,80}$/

/** Element at a path of child indices from the body (`"2.0.1"`), the same paths the bridge uses. */
export function elementAtPath(doc: SourceDocument, path: string): Element | undefined {
  if (!PATH_PATTERN.test(path)) return undefined
  let node: { children: ChildNode[] } = pathRoot(doc)
  let element: Element | undefined
  for (const step of path.split('.')) {
    element = elementChildren(node)[Number(step)]
    if (!element) return undefined
    node = element
  }
  return element
}

export function textOf(node: ChildNode): string {
  if (isText(node)) return node.data
  if (isTag(node)) return node.children.map(textOf).join('')
  return ''
}

export function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function escapeText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
}
