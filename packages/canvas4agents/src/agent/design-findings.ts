import { selectAll } from 'css-select'
import { type ChildNode, type Element, isTag } from 'domhandler'
import { pathOf } from './operations.js'
import { parseSource, type SourceDocument } from './source.js'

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
}

/** Findings kept at most per artboard. */
export const FINDINGS_PER_ARTBOARD = 100

const lineStarts = (html: string) => {
  const starts = [0]
  for (let index = html.indexOf('\n'); index !== -1; index = html.indexOf('\n', index + 1)) {
    starts.push(index + 1)
  }
  return starts
}

/** The element whose start tag is on `line`, else the innermost one around it, under the body. */
function elementOnLine(doc: SourceDocument, starts: number[], line: number): Element | undefined {
  const from = starts[line - 1]
  if (from === undefined) return undefined
  const to = starts[line] ?? doc.html.length
  let opening: Element | undefined
  let around: Element | undefined
  const visit = (nodes: ChildNode[]) => {
    for (const node of nodes) {
      if (!isTag(node)) continue
      const range = doc.rangeOf(node)
      if (range && !range.synthetic) {
        if (range.end <= from || range.start >= to) continue
        if (pathOf(doc, node)) {
          if (!opening && range.start >= from) opening = node
          if (range.start < from) around = node
        }
      }
      visit(node.children)
    }
  }
  visit(doc.root.children)
  return opening ?? around
}

/**
 * Fills `nodeId` of the findings that give a `selector` or a `line` instead, from the HTML that
 * was checked, so an editor can select the element. Findings it cannot place stay as they are.
 */
export function locateFindings(html: string, findings: readonly DesignFinding[]): DesignFinding[] {
  if (!findings.some((finding) => !finding.nodeId && (finding.selector || finding.line))) {
    return [...findings]
  }
  const doc = parseSource(html)
  let starts: number[] | undefined
  return findings.map((finding) => {
    if (finding.nodeId) return finding
    let element: Element | undefined
    if (finding.selector) {
      try {
        element = (selectAll(finding.selector, doc.root) as unknown as Element[]).find((match) =>
          pathOf(doc, match),
        )
      } catch {}
    }
    if (!element && finding.line) {
      starts ??= lineStarts(html)
      element = elementOnLine(doc, starts, finding.line)
    }
    const nodeId = element ? pathOf(doc, element) : ''
    return nodeId ? { ...finding, nodeId } : finding
  })
}

const where = (finding: DesignFinding) =>
  finding.nodeId
    ? ` (element ${finding.nodeId})`
    : finding.selector
      ? ` (${finding.selector})`
      : finding.line
        ? ` (line ${finding.line})`
        : ''

/**
 * The lines a tool result gets for the findings: nothing when there are none, else a header and
 * one line per finding, under the artboard's label (`label(finding)`) when there are several.
 */
export function findingLines(
  findings: readonly DesignFinding[],
  label: (finding: DesignFinding) => string = (finding) => `${finding.file}:${finding.artboard}`,
): string[] {
  if (!findings.length) return []
  const count = findings.length
  const lines = [
    `Design check: ${count} finding${count === 1 ? '' : 's'}. Fix them with canvas_apply unless the brief or the user wants it so.`,
  ]
  const groups = new Map<string, DesignFinding[]>()
  for (const finding of findings) {
    const key = label(finding)
    groups.set(key, [...(groups.get(key) ?? []), finding])
  }
  for (const [key, group] of groups) {
    if (groups.size > 1) lines.push(`${key}:`)
    for (const finding of group) {
      lines.push(`- ${finding.severity} ${finding.rule}: ${finding.message}${where(finding)}`)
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
