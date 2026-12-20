import { selectAll } from 'css-select'
import { type ChildNode, type Element, isTag, isText } from 'domhandler'
import { type DesignFinding, withPlainMessage } from './findings.js'
import { pathOf } from './operations.js'
import { elementAtPath, parseSource, type SourceDocument, textOf } from './source.js'

export {
  type DesignFinding,
  DesignFindings,
  type DesignSeverity,
  FINDING_RULES_LISTED,
  FINDINGS_PER_ARTBOARD,
  findingGroupLines,
  findingLines,
  plainMessage,
} from './findings.js'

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

/** The tags a rule's name implies (such as "skipped-heading"), when it names a kind of element. */
const RULE_TAGS: [RegExp, string[]][] = [
  [/heading/, ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']],
  [/button|cta/, ['button', 'a']],
  [/link/, ['a']],
  [/image|img|alt-text/, ['img', 'picture', 'svg']],
  [/input|field|label|form/, ['input', 'select', 'textarea', 'label']],
]

/**
 * The tags the finding points at: its `tag`, else the first `<tag>` its snippet or message names,
 * else what its rule implies.
 */
function tagsOf(finding: DesignFinding): Set<string> | undefined {
  if (finding.tag?.trim()) return new Set([finding.tag.trim().toLowerCase()])
  const named = /<([a-z][a-z0-9-]*)\b[^<>]*>/i.exec(`${finding.snippet ?? ''} ${finding.message}`)
  if (named?.[1]) return new Set([named[1].toLowerCase()])
  const rule = finding.rule.toLowerCase()
  for (const [pattern, tags] of RULE_TAGS) if (pattern.test(rule)) return new Set(tags)
  return undefined
}

/** Text the snippet or message quotes ("…", “…”, ‘…’, '…'), cut where the linter cut it. */
function quotesOf(finding: DesignFinding): string[] {
  const quotes: string[] = []
  const pattern = /"([^"]+)"|“([^”]+)”|‘([^’]+)’|(?<![\p{L}\p{N}])'([^']+)'(?![\p{L}\p{N}])/gu
  for (const source of [finding.snippet ?? '', finding.message]) {
    for (const match of source.matchAll(pattern)) {
      const text = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '')
        .replace(/(…|\.\.\.)\s*$/, '')
        .replace(/\s+/g, '')
      if (text.length >= 2 && !quotes.includes(text)) quotes.push(text)
    }
  }
  return quotes
}

const squeeze = (text: string) => text.replace(/\s+/g, '')

/** The elements whose own text (else, innermost, whose text) holds a quote. */
function byText(elements: readonly Placed[], quote: string): Placed[] {
  const own = elements.filter((entry) =>
    squeeze(
      entry.element.children
        .filter(isText)
        .map((node) => node.data)
        .join(''),
    ).includes(quote),
  )
  if (own.length) return own
  const holding = elements.filter((entry) => squeeze(textOf(entry.element)).includes(quote))
  return holding.filter(
    (entry) => !holding.some((other) => other !== entry && other.path.startsWith(`${entry.path}.`)),
  )
}

type Line = { from: number; to: number }

const touches = (entry: Placed, line: Line) => entry.start < line.to && entry.end > line.from

/** One of the candidates: told apart by tag, then by line; `approximate` when several remain. */
function pick(
  candidates: readonly Placed[],
  tags: Set<string> | undefined,
  line: Line | undefined,
): Location | undefined {
  let left = candidates
  if (tags) {
    const tagged = left.filter((entry) => tags.has(entry.element.name))
    if (tagged.length) left = tagged
  }
  if (line && left.length > 1) {
    const starting = left.filter((entry) => entry.start >= line.from && entry.start < line.to)
    const onIt = starting.length ? starting : left.filter((entry) => touches(entry, line))
    if (onIt.length) left = onIt
  }
  const [first] = left
  if (!first) return undefined
  return left.length > 1 ? { path: first.path, approximate: true } : { path: first.path }
}

/**
 * Fills `nodeId` of the findings that give a `selector`, a `snippet`, quoted text, a `tag` or a
 * `line` (and `column`) instead, from the HTML that was checked, so an editor can select the
 * element. In order: the selector; the snippet found in the source near the line and column; the
 * element at the column; the element whose text the snippet or message quotes; the element of
 * the tag the finding names (`tag`, a `<tag>` in its text, or one its rule implies) on the line;
 * the line's element. Marks it `approximate` when several remain and nothing told them apart, and
 * leaves it unset when only the body would hold them all. A line past the end of the HTML is not
 * used. Also makes each message plain ({@link plainMessage}). Findings it cannot place keep their
 * other fields.
 */
export function locateFindings(html: string, findings: readonly DesignFinding[]): DesignFinding[] {
  const plain = findings.map(withPlainMessage)
  if (!plain.some((finding) => !finding.nodeId)) return plain
  const doc = parseSource(html)
  let elements: Placed[] | undefined
  let starts: number[] | undefined
  return plain.map((finding) => {
    if (finding.nodeId) return finding
    elements ??= placedElements(doc)
    starts ??= lineStarts(html)
    const from = finding.line ? starts[finding.line - 1] : undefined
    const line =
      from === undefined || !finding.line
        ? undefined
        : { from, to: starts[finding.line] ?? html.length }
    const tags = tagsOf(finding)
    let location: Location | undefined
    if (finding.selector) {
      try {
        const matches = (selectAll(finding.selector, doc.root) as unknown as Element[]).flatMap(
          (match) => elements?.filter((entry) => entry.element === match) ?? [],
        )
        const chosen = pick(matches, undefined, line)
        if (chosen) location = { path: chosen.path }
      } catch {}
    }
    const at =
      line && finding.column && finding.column > 0
        ? Math.min(line.from + finding.column - 1, line.to)
        : undefined
    if (!location && finding.snippet) {
      location = bySnippet(html, elements, finding.snippet, at, line)
    }
    if (!location && at !== undefined) {
      const around = innermost(elements, at)
      if (around) location = { path: around.path }
    }
    if (!location) {
      for (const quote of quotesOf(finding)) {
        location = pick(byText(elements, quote), tags, line)
        if (location) break
      }
    }
    if (!location && line && tags) {
      const tagged = elements.filter(
        (entry) =>
          tags.has(entry.element.name) && entry.start >= line.from && entry.start < line.to,
      )
      if (tagged.length === 1 && tagged[0]) location = { path: tagged[0].path }
      else if (tagged.length > 1) location = onLine(doc, tagged, line.from, line.to)
    }
    if (!location && line) location = onLine(doc, elements, line.from, line.to)
    if (!location) return finding
    return {
      ...finding,
      nodeId: location.path,
      ...(location.approximate ? { approximate: true } : {}),
    }
  })
}
