import { selectAll } from 'css-select'
import { type ChildNode, type Element, isTag } from 'domhandler'
import { pathOf } from './operations.js'
import { elementAtPath, parseSource, type SourceDocument } from './source.js'

export type DesignSeverity = 'error' | 'warning' | 'info'

/**
 * What a design check (a linter the host plugs in, such as Impeccable's detector) found on an
 * artboard. canvas4agents ships no linter: the host's `designCheck` hook returns these.
 */
export type DesignFinding = {
  /** Slug of the artboard's canvas file. */
  file: string
  /** The artboard's id in its file. */
  artboard: string
  /** The rule that fired, such as "low-contrast". */
  rule: string
  severity: DesignSeverity
  message: string
  /** The element, as a path id (`nodeId`, as canvas_describe gives it). */
  nodeId?: string
  /** Or a CSS selector of it: the tools turn it into `nodeId`. */
  selector?: string
  /** Or the 1-based line of its start tag in the artboard's HTML: the tools turn it into `nodeId`. */
  line?: number
  /** The 1-based column on `line` where the finding starts, when the linter gives it. */
  column?: number
  /**
   * The source the finding is about (such as the start tag), when the linter gives it: the tools
   * look for it near `line` and `column` to find the element when the line holds several.
   */
  snippet?: string
  /**
   * Set by the tools when `nodeId` is only near the finding (the line held several elements and
   * nothing told them apart): the editor says "near" and the tools "around".
   */
  approximate?: boolean
}

/** Findings kept at most per artboard. */
export const FINDINGS_PER_ARTBOARD = 100

/** Rules listed at most per artboard in a tool result (the store keeps every finding). */
export const FINDING_RULES_LISTED = 8

const lineStarts = (html: string) => {
  const starts = [0]
  for (let index = html.indexOf('\n'); index !== -1; index = html.indexOf('\n', index + 1)) {
    starts.push(index + 1)
  }
  return starts
}

/** An element under the body with its source range and path. */
type Placed = { element: Element; start: number; end: number; path: string }

function placedElements(doc: SourceDocument): Placed[] {
  const placed: Placed[] = []
  const visit = (nodes: ChildNode[]) => {
    for (const node of nodes) {
      if (!isTag(node)) continue
      const range = doc.rangeOf(node)
      if (range && !range.synthetic) {
        const path = pathOf(doc, node)
        if (path) placed.push({ element: node, start: range.start, end: range.end, path })
      }
      visit(node.children)
    }
  }
  visit(doc.root.children)
  return placed
}

/** The innermost element whose source holds `from`..`to` (elements are in document order). */
function innermost(elements: readonly Placed[], from: number, to = from + 1): Placed | undefined {
  let found: Placed | undefined
  for (const entry of elements) {
    if (entry.start > from) break
    if (entry.end >= to) found = entry
  }
  return found
}

type Location = { path: string; approximate?: boolean }

/** The elements whose start tags are on a line; several are placed at their closest common one. */
function onLine(doc: SourceDocument, elements: readonly Placed[], from: number, to: number) {
  const starting = elements.filter((entry) => entry.start >= from && entry.start < to)
  const [first] = starting
  if (!first) {
    // A line inside an element (its text, a long attribute): that element.
    const around = innermost(elements, from)
    return around ? { path: around.path } : undefined
  }
  if (starting.length === 1) return { path: first.path }
  const steps = starting.map((entry) => entry.path.split('.'))
  const common: string[] = []
  for (let index = 0; steps.every((path) => path[index] === steps[0]?.[index]); index++) {
    const step = steps[0]?.[index]
    if (step === undefined) break
    common.push(step)
  }
  // Their only common ancestor is the body (a page on one line): no element would be honest.
  if (!common.length || !elementAtPath(doc, common.join('.'))) return undefined
  return { path: common.join('.'), approximate: true }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Where a snippet is in the source, as a pattern that lets whitespace vary (`…` cut off). */
function snippetPattern(snippet: string): RegExp | undefined {
  const words = snippet
    .replace(/(…|\.\.\.)\s*$/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.join(' ').length < 3) return undefined
  return new RegExp(words.map(escapeRegExp).join('\\s+'), 'g')
}

/** The element a snippet points to: its match nearest `at` (or on the line), else the only one. */
function bySnippet(
  html: string,
  elements: readonly Placed[],
  snippet: string,
  at: number | undefined,
  line: { from: number; to: number } | undefined,
): Location | undefined {
  const pattern = snippetPattern(snippet)
  if (!pattern) return undefined
  const matches: { start: number; end: number }[] = []
  for (const match of html.matchAll(pattern)) {
    matches.push({ start: match.index, end: match.index + match[0].length })
    if (matches.length >= 500) break
  }
  let candidates = matches
  if (line) {
    const onIt = matches.filter((match) => match.start < line.to && match.end > line.from)
    if (onIt.length) candidates = onIt
  }
  if (at !== undefined) {
    const distance = (match: { start: number; end: number }) =>
      at < match.start ? match.start - at : at >= match.end ? at - match.end + 1 : 0
    candidates = [...candidates].sort((a, b) => distance(a) - distance(b)).slice(0, 1)
  }
  const [match] = candidates
  if (!match) return undefined
  const element =
    elements.find((entry) => entry.start === match.start) ??
    innermost(elements, match.start, match.end)
  if (!element) return undefined
  return candidates.length > 1 ? { path: element.path, approximate: true } : { path: element.path }
}

/**
 * Detector messages as one plain sentence: dashes used as punctuation (— and spaced –) become
 * ": " (the first, when nothing before has a colon) or ", ", and whitespace collapses. A range such
 * as `4–5` keeps its dash.
 */
export function plainMessage(message: string): string {
  let out = ''
  let last = 0
  let first = true
  for (const match of message.matchAll(/\s*([—–])\s*/g)) {
    const at = match.index
    const end = at + match[0].length
    const previous = message[at - 1] ?? ''
    const next = message[end] ?? ''
    out += message.slice(last, at)
    last = end
    if (match[0] === '–' && /\d/.test(previous) && /\d/.test(next)) {
      out += '–'
      continue
    }
    const head = out.trimEnd()
    if (!head || !next.trim()) {
      out = head
      continue
    }
    out = /[,;:.!?(]$/.test(head)
      ? `${head} `
      : `${head}${first && !head.includes(':') ? ': ' : ', '}`
    first = false
  }
  out += message.slice(last)
  return out.replace(/\s+/g, ' ').trim()
}

const withPlainMessage = (finding: DesignFinding): DesignFinding => {
  const message = plainMessage(finding.message)
  return message === finding.message ? finding : { ...finding, message }
}

/**
 * Fills `nodeId` of the findings that give a `selector`, a `snippet` or a `line` (and `column`)
 * instead, from the HTML that was checked, so an editor can select the element; marks it
 * `approximate` when the line held several elements and nothing told them apart, and leaves it
 * unset when only the body would hold them all. Also makes each message plain
 * ({@link plainMessage}). Findings it cannot place keep their other fields.
 */
export function locateFindings(html: string, findings: readonly DesignFinding[]): DesignFinding[] {
  const plain = findings.map(withPlainMessage)
  if (
    !plain.some(
      (finding) => !finding.nodeId && (finding.selector || finding.line || finding.snippet),
    )
  ) {
    return plain
  }
  const doc = parseSource(html)
  let elements: Placed[] | undefined
  let starts: number[] | undefined
  return plain.map((finding) => {
    if (finding.nodeId) return finding
    let location: Location | undefined
    if (finding.selector) {
      try {
        const element = (selectAll(finding.selector, doc.root) as unknown as Element[]).find(
          (match) => pathOf(doc, match),
        )
        if (element) location = { path: pathOf(doc, element) }
      } catch {}
    }
    if (!location && (finding.line || finding.snippet)) {
      elements ??= placedElements(doc)
      starts ??= lineStarts(html)
      const from = finding.line ? starts[finding.line - 1] : undefined
      const line =
        from === undefined || !finding.line
          ? undefined
          : { from, to: starts[finding.line] ?? html.length }
      const at =
        line && finding.column && finding.column > 0
          ? Math.min(line.from + finding.column - 1, line.to)
          : undefined
      if (finding.snippet) location = bySnippet(html, elements, finding.snippet, at, line)
      if (!location && at !== undefined) {
        const around = innermost(elements, at)
        if (around) location = { path: around.path }
      }
      if (!location && line) location = onLine(doc, elements, line.from, line.to)
    }
    if (!location) return finding
    return {
      ...finding,
      nodeId: location.path,
      ...(location.approximate ? { approximate: true } : {}),
    }
  })
}

const where = (finding: DesignFinding) =>
  finding.nodeId
    ? `${finding.approximate ? 'around element' : 'element'} ${finding.nodeId}`
    : finding.selector
      ? finding.selector
      : finding.line
        ? `line ${finding.line}`
        : ''

const RANK: Record<DesignSeverity, number> = { error: 0, warning: 1, info: 2 }

/** Findings of the same rule and severity, most severe and most frequent first. */
function byRule(findings: readonly DesignFinding[]) {
  const groups = new Map<string, { first: DesignFinding; count: number }>()
  for (const finding of findings) {
    const key = `${finding.severity}\n${finding.rule}`
    const group = groups.get(key)
    if (group) group.count++
    else groups.set(key, { first: finding, count: 1 })
  }
  return [...groups.values()].sort(
    (a, b) => RANK[a.first.severity] - RANK[b.first.severity] || b.count - a.count,
  )
}

/**
 * The lines a tool result gets for the findings: nothing when there are none, else a header and,
 * under the artboard's label (`label(finding)`) when there are several, one line per rule and
 * severity with its count, an example message and the element of the first. At most `limit`
 * rules per artboard (the rest is counted).
 */
export function findingLines(
  findings: readonly DesignFinding[],
  label: (finding: DesignFinding) => string = (finding) => `${finding.file}:${finding.artboard}`,
  limit = FINDING_RULES_LISTED,
): string[] {
  if (!findings.length) return []
  const count = findings.length
  const lines = [
    `Design check: ${count} finding${count === 1 ? '' : 's'}. Fix them with canvas_apply unless the brief or the user wants it so.`,
  ]
  const artboards = new Map<string, DesignFinding[]>()
  for (const finding of findings) {
    const key = label(finding)
    artboards.set(key, [...(artboards.get(key) ?? []), finding])
  }
  for (const [key, list] of artboards) {
    if (artboards.size > 1) lines.push(`${key}:`)
    const groups = byRule(list)
    for (const { first, count: times } of groups.slice(0, limit)) {
      const place = where(first)
      const at = place ? ` (${times > 1 ? `first ${place}` : place})` : ''
      lines.push(
        `- ${first.severity} ${first.rule}${times > 1 ? ` ×${times}` : ''}: ${first.message}${at}`,
      )
    }
    const rest = groups.slice(limit)
    if (rest.length) {
      const more = rest.reduce((sum, group) => sum + group.count, 0)
      lines.push(
        `- …and ${rest.length} more rule${rest.length === 1 ? '' : 's'} (${more} finding${more === 1 ? '' : 's'})`,
      )
    }
  }
  return lines
}

/**
 * The latest design-check findings of each artboard, in memory: the tools put them here after a
 * check and an editor shows them (the Studio's `designFindings` option). Keyed by project key,
 * file slug and artboard id.
 */
export class DesignFindings {
  readonly #entries = new Map<string, DesignFinding[]>()
  readonly #limit: number

  /** `limit`: artboards kept at most; the ones checked longest ago go first. */
  constructor(limit = 500) {
    this.#limit = limit
  }

  /** The checked artboards' findings, replacing what they had (none = clean). */
  set(
    project: string,
    file: string,
    artboards: readonly string[],
    findings: readonly DesignFinding[],
  ): void {
    for (const artboard of artboards) {
      const key = keyOf(project, file, artboard)
      const own = findings
        .filter((finding) => finding.file === file && finding.artboard === artboard)
        .slice(0, FINDINGS_PER_ARTBOARD)
        .map(withPlainMessage)
      this.#entries.delete(key)
      if (own.length) this.#entries.set(key, own)
    }
    while (this.#entries.size > this.#limit) {
      this.#entries.delete(this.#entries.keys().next().value as string)
    }
  }

  /** A file's findings by artboard id (artboards without findings left out). */
  of(project: string, file: string): Record<string, DesignFinding[]> {
    const prefix = keyOf(project, file, '')
    const result: Record<string, DesignFinding[]> = {}
    for (const [key, findings] of this.#entries) {
      if (key.startsWith(prefix)) result[key.slice(prefix.length)] = [...findings]
    }
    return result
  }

  /** Forgets an artboard's findings (it was deleted). */
  clear(project: string, file: string, artboard: string): void {
    this.#entries.delete(keyOf(project, file, artboard))
  }
}

const keyOf = (project: string, file: string, artboard: string) =>
  `${project}\n${file}\n${artboard}`
