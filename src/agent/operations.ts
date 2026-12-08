import { selectAll } from 'css-select'
import { type ChildNode, type Element, isTag } from 'domhandler'
import {
  collapse,
  elementAtPath,
  elementChildren,
  escapeAttribute,
  escapeText,
  PATH_PATTERN,
  parseSource,
  pathRoot,
  type SourceDocument,
  type SourceRange,
  textOf,
} from './source.js'

export const OPERATION_TYPES = [
  'replace',
  'setHtml',
  'setText',
  'setAttributes',
  'remove',
  'insertBefore',
  'insertAfter',
  'prepend',
  'append',
  'appendCss',
] as const

export type OperationType = (typeof OPERATION_TYPES)[number]

/**
 * One change to a document. Element operations target exactly one element by `selector` (CSS)
 * or `nodeId` (an id from {@link describe}, a path of child indices from `<body>` like `"2.0.1"`);
 * `all: true` lets a selector change every match.
 *
 * - `replace`: the element → `content` (HTML).
 * - `setHtml`: the element's children → `content` (HTML).
 * - `setText`: the element's children → `content` as plain text.
 * - `setAttributes`: `attributes`, where `null` removes one.
 * - `remove`: drops the element.
 * - `insertBefore` / `insertAfter` / `prepend` / `append`: `content` (HTML) next to or inside it.
 * - `appendCss`: `content` (CSS) in a new `<style>` at the end of `<head>`; no target.
 */
export type Operation = {
  op: OperationType
  selector?: string
  nodeId?: string
  content?: string
  attributes?: Record<string, string | null>
  all?: boolean
}

/** What an operation changed: the target as sent, how many elements matched, the first tag. */
export type AppliedOperation = {
  op: OperationType
  target: string
  matched: number
  tag: string
  /** Path id of the first element changed (as it was before the change). */
  nodeId?: string
}

export type OperationErrorCode = 'invalid' | 'no_match' | 'ambiguous' | 'too_large'

export type OperationError = {
  ok: false
  code: OperationErrorCode
  /** Index of the operation that failed. */
  op?: number
  /** Elements the target matched (0 for `no_match`, several for `ambiguous`). */
  found?: number
  /** Up to five of the matched elements, so the agent can pick one by `nodeId`. */
  matches?: { nodeId: string; tag: string; text: string }[]
  message: string
}

export type OperationsResult =
  | { ok: true; html: string; applied: AppliedOperation[] }
  | OperationError

export type ApplyOperationsOptions = {
  /** Refuses a result longer than this many characters. Default 400 KB. */
  maxHtmlBytes?: number
}

export const DEFAULT_MAX_DOCUMENT_BYTES = 400 * 1024

const CONTENT_OPS = new Set<OperationType>([
  'replace',
  'setHtml',
  'setText',
  'insertBefore',
  'insertAfter',
  'prepend',
  'append',
  'appendCss',
])
const INNER_OPS = new Set<OperationType>(['setHtml', 'setText', 'prepend', 'append'])
/** Operations that rewrite everything inside the element: a nested match inside is moot. */
const COVERING_OPS = new Set<OperationType>(['replace', 'remove', 'setHtml', 'setText'])
const ATTRIBUTE_NAME = /^[^\s"'>/=\p{Cc}]+$/u

type Splice = { start: number; end: number; text: string }

/**
 * Applies the operations in order to `html` and returns the new HTML; nothing outside the
 * touched elements changes, byte for byte. A target that matches nothing, or several elements
 * without `all`, fails the whole call: editing the wrong element silently is worse than asking
 * for a better selector. Pure: no I/O, the caller decides what to store.
 */
export function applyOperations(
  html: string,
  operations: readonly Operation[],
  options: ApplyOperationsOptions = {},
): OperationsResult {
  const maxBytes = options.maxHtmlBytes ?? DEFAULT_MAX_DOCUMENT_BYTES
  let next = html
  const applied: AppliedOperation[] = []
  for (const [index, operation] of operations.entries()) {
    const step = applyOne(next, operation, index)
    if (!step.ok) return step
    next = step.html
    applied.push(step.applied)
  }
  if (next.length > maxBytes) {
    return {
      ok: false,
      code: 'too_large',
      message: `The result has ${next.length} characters; a document takes at most ${maxBytes}. Nothing was saved.`,
    }
  }
  return { ok: true, html: next, applied }
}

function applyOne(
  html: string,
  operation: Operation,
  index: number,
): { ok: true; html: string; applied: AppliedOperation } | OperationError {
  const label = `operations[${index}]`
  const fail = (message: string, extra: Partial<OperationError> = {}): OperationError => ({
    ok: false,
    code: 'invalid',
    op: index,
    message: `${label}: ${message}`,
    ...extra,
  })
  if (!OPERATION_TYPES.includes(operation.op)) {
    return fail(`unknown op "${String(operation.op)}". Use one of: ${OPERATION_TYPES.join(', ')}.`)
  }
  if (CONTENT_OPS.has(operation.op) && typeof operation.content !== 'string') {
    return fail(`${operation.op} needs \`content\`.`)
  }
  const doc = parseSource(html)
  if (operation.op === 'appendCss') return appendCss(doc, operation.content ?? '', fail)
  if (operation.op === 'setAttributes') {
    const attributes = operation.attributes
    if (!attributes || typeof attributes !== 'object' || !Object.keys(attributes).length) {
      return fail('setAttributes needs `attributes` (a value, or null to remove one).')
    }
    const badName = Object.keys(attributes).find((name) => !ATTRIBUTE_NAME.test(name))
    if (badName !== undefined) return fail(`"${badName}" is not a valid attribute name.`)
  }

  const hasSelector = typeof operation.selector === 'string' && operation.selector.trim() !== ''
  const hasNodeId = typeof operation.nodeId === 'string' && operation.nodeId !== ''
  if (hasSelector === hasNodeId) return fail('send exactly one of `selector` or `nodeId`.')
  const target = hasSelector ? (operation.selector as string) : `nodeId ${operation.nodeId}`

  let matches: Element[]
  if (hasNodeId) {
    const nodeId = operation.nodeId as string
    if (!PATH_PATTERN.test(nodeId)) {
      return fail(`\`nodeId\` must be an id from describe, like "2.0.1"; got "${nodeId}".`)
    }
    const element = elementAtPath(doc, nodeId)
    matches = element ? [element] : []
  } else {
    try {
      matches = selectAll(operation.selector as string, doc.root) as unknown as Element[]
    } catch (error) {
      return fail(
        `${target} is not a valid selector (${error instanceof Error ? error.message : String(error)}).`,
      )
    }
  }

  if (matches.length === 0) {
    return fail(
      `${target} matched nothing, so nothing was saved. The document may have changed (someone may have edited it by hand): read or describe it again and target an element that exists now.`,
      { code: 'no_match', found: 0 },
    )
  }
  if (matches.length > 1 && !operation.all) {
    const listed = matches.slice(0, 5).map((element) => summarize(doc, element))
    return fail(
      `${target} matched ${matches.length} elements, so nothing was saved: ${listed
        .map(
          (match) => `${match.nodeId || '?'} <${match.tag}>${match.text ? ` "${match.text}"` : ''}`,
        )
        .join(
          ', ',
        )}${matches.length > 5 ? ', …' : ''}. Use a more specific selector, a \`nodeId\`, or \`all: true\` to change every match.`,
      { code: 'ambiguous', found: matches.length, matches: listed },
    )
  }

  const first = matches[0] as Element
  const ranges: { element: Element; range: SourceRange }[] = []
  for (const element of matches) {
    const range = doc.rangeOf(element)
    if (!range || range.synthetic) {
      return fail(`${target} matched an element the parser made up (no tag in the source).`)
    }
    if (INNER_OPS.has(operation.op) && range.empty) {
      return fail(
        `${target} is a <${element.name}>, which has no content; ${operation.op} needs one.`,
      )
    }
    ranges.push({ element, range })
  }

  // With `all`, a match inside another match that rewrites its whole inside is already gone.
  const kept = COVERING_OPS.has(operation.op)
    ? ranges.filter(
        ({ range }) =>
          !ranges.some(
            (other) =>
              other.range !== range &&
              other.range.start <= range.start &&
              other.range.end >= range.end,
          ),
      )
    : ranges

  const splices: Splice[] = []
  for (const { element, range } of kept) {
    const splice = spliceFor(html, element, range, operation)
    if (typeof splice === 'string') return fail(`${target}: ${splice}`)
    splices.push(...splice)
  }

  const next = applySplices(html, splices)
  if (next === undefined) return fail(`${target}: the matches overlap; target them one by one.`)
  const path = pathOf(doc, first)
  return {
    ok: true,
    html: next,
    applied: {
      op: operation.op,
      target,
      matched: matches.length,
      tag: first.name,
      ...(path ? { nodeId: path } : {}),
    },
  }
}

function spliceFor(
  html: string,
  element: Element,
  range: SourceRange,
  operation: Operation,
): Splice[] | string {
  const content = operation.content ?? ''
  switch (operation.op) {
    case 'replace':
      return [{ start: range.start, end: range.end, text: content }]
    case 'remove':
      return [{ start: range.start, end: range.end, text: '' }]
    case 'setHtml':
      return [{ start: range.contentStart, end: range.contentEnd, text: content }]
    case 'setText':
      return [{ start: range.contentStart, end: range.contentEnd, text: escapeText(content) }]
    case 'insertBefore':
      return [{ start: range.start, end: range.start, text: content }]
    case 'insertAfter':
      return [{ start: range.end, end: range.end, text: content }]
    case 'prepend':
      return [{ start: range.contentStart, end: range.contentStart, text: content }]
    case 'append':
      return [{ start: range.contentEnd, end: range.contentEnd, text: content }]
    case 'setAttributes':
      return attributeSplices(html, element, range, operation.attributes ?? {})
    default:
      return `unsupported op ${operation.op}.`
  }
}

type RawAttribute = { name: string; start: number; end: number }

/** Attributes of a start tag with their positions in the source. */
function rawAttributes(html: string, element: Element, range: SourceRange): RawAttribute[] {
  const pattern = /([^\s"'>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/gy
  const attributes: RawAttribute[] = []
  let at = range.start + 1 + element.name.length
  while (at < range.tagEnd) {
    const char = html[at] as string
    if (/\s|\//.test(char)) {
      at++
      continue
    }
    pattern.lastIndex = at
    const match = pattern.exec(html)
    if (!match || match.index !== at) break
    attributes.push({
      name: (match[1] as string).toLowerCase(),
      start: at,
      end: at + match[0].length,
    })
    at += match[0].length
  }
  return attributes
}

function attributeSplices(
  html: string,
  element: Element,
  range: SourceRange,
  attributes: Record<string, string | null>,
): Splice[] {
  const raw = rawAttributes(html, element, range)
  const splices: Splice[] = []
  let added = ''
  for (const [name, value] of Object.entries(attributes)) {
    const lower = name.toLowerCase()
    const existing = raw.filter((attribute) => attribute.name === lower)
    if (value === null) {
      for (const attribute of existing) {
        let start = attribute.start
        while (start > range.start && /\s/.test(html[start - 1] as string)) start--
        splices.push({ start, end: attribute.end, text: '' })
      }
      continue
    }
    const text = `${name}="${escapeAttribute(String(value))}"`
    const [head, ...duplicates] = existing
    if (!head) {
      added += ` ${text}`
      continue
    }
    splices.push({ start: head.start, end: head.end, text })
    for (const attribute of duplicates)
      splices.push({ start: attribute.start, end: attribute.end, text: '' })
  }
  if (added) {
    let at = range.tagEnd
    if (html[at - 1] === '/') at--
    while (at > range.start && /\s/.test(html[at - 1] as string)) at--
    splices.push({ start: at, end: at, text: added })
  }
  return splices
}

/** Applies splices from the end; `undefined` when two of them overlap. */
function applySplices(html: string, splices: Splice[]): string | undefined {
  const sorted = [...splices].sort((a, b) => a.start - b.start || a.end - b.end)
  for (let index = 1; index < sorted.length; index++) {
    const previous = sorted[index - 1] as Splice
    const current = sorted[index] as Splice
    if (current.start < previous.end) return undefined
  }
  let next = html
  for (let index = sorted.length - 1; index >= 0; index--) {
    const splice = sorted[index] as Splice
    next = next.slice(0, splice.start) + splice.text + next.slice(splice.end)
  }
  return next
}

function appendCss(
  doc: SourceDocument,
  css: string,
  fail: (message: string) => OperationError,
): { ok: true; html: string; applied: AppliedOperation } | OperationError {
  const head = (selectAll('head', doc.root) as unknown as Element[])[0]
  const range = head ? doc.rangeOf(head) : undefined
  if (!range || range.synthetic) {
    return fail('appendCss needs a <head> in the document; edit its <style> with setHtml instead.')
  }
  // `</style>` inside the CSS would close the element; `\3c ` is the same character in CSS.
  const style = `<style>\n${css.replaceAll('<', '\\3c ')}\n</style>`
  const html = doc.html.slice(0, range.contentEnd) + style + doc.html.slice(range.contentEnd)
  return { ok: true, html, applied: { op: 'appendCss', target: 'head', matched: 1, tag: 'head' } }
}

/** Path id of an element under the body, `''` when it is not under it (in `<head>`). */
export function pathOf(doc: SourceDocument, element: Element): string {
  const top = elementChildren(pathRoot(doc))
  const steps: number[] = []
  let node: Element = element
  while (!top.includes(node)) {
    const parent = node.parent
    if (!parent || !isTag(parent as ChildNode)) return ''
    steps.unshift(elementChildren(parent as Element).indexOf(node))
    node = parent as Element
  }
  steps.unshift(top.indexOf(node))
  return steps.join('.')
}

function summarize(doc: SourceDocument, element: Element) {
  const text = collapse(textOf(element))
  return {
    nodeId: pathOf(doc, element),
    tag: element.name,
    text: text.length > 40 ? `${text.slice(0, 40)}…` : text,
  }
}
