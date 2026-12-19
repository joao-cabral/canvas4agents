import { selectAll } from 'css-select'
import { type Element, isText } from 'domhandler'
import { pathOf } from './operations.js'
import {
  collapse,
  elementAtPath,
  elementChildren,
  parseSource,
  pathRoot,
  textOf,
} from './source.js'

/** One element of the outline. `id` is its path from `<body>`: send it as `nodeId`. */
export type DescribedNode = {
  id: string
  tag: string
  /** Explicit `role` attribute. */
  role?: string
  /** Accessible name from `aria-label`, `alt`, `title` or `placeholder`. */
  name?: string
  /** Short text of a text element (its own text and its inline children's). */
  text?: string
  /** Attributes worth targeting: `id`, `class`, `href`, `src`, `type`, `data-*`… */
  attributes?: Record<string, string>
  /**
   * A free-hand drawing of the user (`<svg data-component="sketch">`): its strokes and its box in
   * page px, instead of its paths.
   */
  sketch?: { strokes: number; box?: { x: number; y: number; width: number; height: number } }
  children: DescribedNode[]
}

export type DescribeOptions = {
  /** Most elements in the outline. Default 250. */
  maxNodes?: number
  /** Longest text per element, in characters. Default 80. */
  maxText?: number
  /** Outline only the subtree of this node id. */
  root?: string
  /** Levels below the root to include. Default unlimited. */
  maxDepth?: number
}

export type DocumentDescription = {
  title?: string
  nodes: DescribedNode[]
  /** Elements listed. */
  count: number
  /** Some elements were left out (over `maxNodes` or `maxDepth`). */
  truncated: boolean
  /** The outline as indented lines, one element per line: what to show a model. */
  text: string
}

const SKIP = new Set([
  'script',
  'style',
  'noscript',
  'template',
  'link',
  'meta',
  'base',
  'head',
  'title',
])
/** Shown as one node, without their insides. */
const OPAQUE = new Set(['svg', 'math', 'iframe', 'video', 'audio', 'canvas', 'picture', 'select'])
/** Children worth listing even inside a text element. */
const INTERACTIVE = new Set([
  'a',
  'button',
  'img',
  'input',
  'select',
  'textarea',
  'svg',
  'video',
  'iframe',
  'picture',
])
const KEPT_ATTRIBUTES = [
  'href',
  'src',
  'type',
  'name',
  'value',
  'for',
  'action',
  'method',
  'target',
  'hidden',
  'disabled',
  'checked',
]
const NAME_ATTRIBUTES = ['aria-label', 'alt', 'title', 'placeholder']

/**
 * A short, stable outline of a document for an agent: tag, id/classes, useful attributes and a
 * short text per element, with ids that {@link applyOperations} accepts as `nodeId`. Wrappers
 * with nothing of their own (no text, no attributes, one child) are folded into their child, and
 * the outline stops at `maxNodes`.
 */
export function describe(html: string, options: DescribeOptions = {}): DocumentDescription {
  const maxNodes = options.maxNodes ?? 250
  const maxText = options.maxText ?? 80
  const maxDepth = options.maxDepth ?? Number.POSITIVE_INFINITY
  const doc = parseSource(html)
  const titleElement = (selectAll('title', doc.root) as unknown as Element[])[0]
  const title = titleElement ? clip(collapse(textOf(titleElement)), maxText) : undefined

  let count = 0
  let truncated = false

  const clipText = (text: string) => clip(collapse(text), maxText)

  function visit(element: Element, depth: number): DescribedNode[] {
    if (SKIP.has(element.name)) return []
    if (count >= maxNodes) {
      truncated = true
      return []
    }
    const children = elementChildren(element).filter((child) => !SKIP.has(child.name))
    const ownText = element.children.some((child) => isText(child) && child.data.trim() !== '')
    const attributes = usefulAttributes(element)
    const role = element.attribs.role
    const name = NAME_ATTRIBUTES.map((key) => element.attribs[key]).find(Boolean)
    const plain = !ownText && !attributes && !role && !name

    // A wrapper with nothing of its own and one child: list the child in its place.
    if (plain && children.length === 1 && !OPAQUE.has(element.name)) {
      return visit(children[0] as Element, depth)
    }
    if (plain && children.length === 0 && (element.name === 'div' || element.name === 'span')) {
      return []
    }

    count++
    const node: DescribedNode = { id: pathOf(doc, element), tag: element.name, children: [] }
    if (role) node.role = role
    if (name) node.name = clipText(name)
    if (attributes) node.attributes = attributes
    if (ownText) node.text = clipText(textOf(element))
    if (element.name === 'svg' && element.attribs['data-component'] === 'sketch') {
      node.sketch = sketchOf(element)
    }
    if (OPAQUE.has(element.name)) return [node]

    const listed = ownText ? children.filter((child) => INTERACTIVE.has(child.name)) : children
    if (listed.length && depth >= maxDepth) {
      truncated = true
      return [node]
    }
    for (const child of listed) node.children.push(...visit(child, depth + 1))
    return [node]
  }

  let roots: Element[]
  if (options.root) {
    const start = elementAtPath(doc, options.root)
    roots = start ? [start] : []
  } else {
    roots = elementChildren(pathRoot(doc))
  }
  const nodes = roots.flatMap((element) => visit(element, 0))
  const lines: string[] = []
  if (title && !options.root) lines.push(`title: ${JSON.stringify(title)}`)
  const write = (node: DescribedNode, depth: number) => {
    lines.push(`${'  '.repeat(depth)}${line(node)}`)
    for (const child of node.children) write(child, depth + 1)
  }
  for (const node of nodes) write(node, 0)
  if (truncated) lines.push('… (more elements left out: describe a subtree with `root`)')
  return {
    ...(title ? { title } : {}),
    nodes,
    count,
    truncated,
    text: lines.join('\n'),
  }
}

const SHAPES = 'path, line, polyline, polygon, circle, ellipse, rect'

/** Strokes and page box of a sketch: the viewBox (page px), or else its left/top/width/height. */
function sketchOf(element: Element): NonNullable<DescribedNode['sketch']> {
  const strokes = (selectAll(SHAPES, element) as unknown as Element[]).length
  const fromViewBox = (element.attribs.viewBox ?? element.attribs.viewbox ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const style = element.attribs.style ?? ''
  const px = (name: string) => {
    const match = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(-?[\\d.]+)px`).exec(style)
    return match ? Number(match[1]) : Number.NaN
  }
  const box =
    fromViewBox.length === 4 && fromViewBox.every(Number.isFinite)
      ? fromViewBox
      : [px('left'), px('top'), px('width'), px('height')]
  const [x = 0, y = 0, width = 0, height = 0] = box.map((value) => Math.round(value))
  return box.every(Number.isFinite) ? { strokes, box: { x, y, width, height } } : { strokes }
}

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

function usefulAttributes(element: Element): Record<string, string> | undefined {
  const result: Record<string, string> = {}
  const { attribs } = element
  if (attribs.id) result.id = attribs.id
  if (attribs.class) {
    const classes = attribs.class.split(/\s+/).filter(Boolean)
    if (classes.length) {
      result.class = classes.slice(0, 4).join(' ') + (classes.length > 4 ? ' …' : '')
    }
  }
  for (const key of KEPT_ATTRIBUTES) {
    const value = attribs[key]
    if (value !== undefined) result[key] = clip(value, 80)
  }
  for (const [key, value] of Object.entries(attribs)) {
    if (key.startsWith('data-')) result[key] = clip(value, 60)
  }
  return Object.keys(result).length ? result : undefined
}

function line(node: DescribedNode): string {
  if (node.sketch) {
    const { strokes, box } = node.sketch
    const where = box ? `, box ${box.x},${box.y} ${box.width}×${box.height}` : ''
    return `[${node.id}] svg sketch: ${strokes} ${strokes === 1 ? 'stroke' : 'strokes'}${where}`
  }
  const { id, class: className, ...rest } = node.attributes ?? {}
  let head = `[${node.id}] ${node.tag}`
  if (id) head += `#${id}`
  if (className) head += `.${className.split(' ').join('.')}`
  const parts = [head]
  if (node.role) parts.push(`role=${node.role}`)
  if (node.name) parts.push(`name=${JSON.stringify(node.name)}`)
  for (const [key, value] of Object.entries(rest)) {
    parts.push(value === '' ? key : `${key}=${JSON.stringify(value)}`)
  }
  if (node.text) parts.push(JSON.stringify(node.text))
  return parts.join(' ')
}
