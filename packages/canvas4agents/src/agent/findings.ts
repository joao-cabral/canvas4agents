// Design findings without the HTML parser: their type, plain messages, the lines a tool result or
// a note lists (grouped by rule) and the store of the latest per artboard. A page can import this
// (`canvas4agents/agent/findings`) without bundling the parser that places findings on elements.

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
  /**
   * The element's tag name (such as "p" or "button"), when the linter gives it: it tells apart the
   * elements on `line` and the ones whose text the message quotes.
   */
  tag?: string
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
  /**
   * Set by the tools to `'artboard'` when the finding is about the whole page (a font, the page's
   * outline) and nothing in it names an element: it has no `nodeId`, and the editor and the tools
   * say "whole artboard".
   */
  scope?: 'artboard'
}

/** Findings kept at most per artboard. */
export const FINDINGS_PER_ARTBOARD = 100

/** Rules listed at most per artboard in a tool result (the store keeps every finding). */
export const FINDING_RULES_LISTED = 8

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

/** The finding with a plain message. */
export const withPlainMessage = (finding: DesignFinding): DesignFinding => {
  const message = plainMessage(finding.message)
  return message === finding.message ? finding : { ...finding, message }
}

const where = (finding: DesignFinding) =>
  finding.nodeId
    ? `${finding.approximate ? 'around element' : 'element'} ${finding.nodeId}`
    : finding.selector
      ? finding.selector
      : finding.line
        ? `line ${finding.line}`
        : finding.scope === 'artboard'
          ? 'whole artboard'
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
 * One artboard's findings as lines: one per rule and severity (most severe and most frequent
 * first) with its count, an example message and the element of the first, at most `limit` rules
 * and then `- …and N more rules (M findings)`. What a tool result lists under each artboard and
 * what a note asking the agent to fix them can list.
 */
export function findingGroupLines(
  findings: readonly DesignFinding[],
  limit = FINDING_RULES_LISTED,
): string[] {
  const lines: string[] = []
  const groups = byRule(findings)
  for (const { first, count } of groups.slice(0, limit)) {
    const place = where(first)
    const at = place
      ? ` (${count > 1 && first.scope !== 'artboard' ? `first ${place}` : place})`
      : ''
    lines.push(
      `- ${first.severity} ${first.rule}${count > 1 ? ` ×${count}` : ''}: ${first.message}${at}`,
    )
  }
  const rest = groups.slice(limit)
  if (rest.length) {
    const more = rest.reduce((sum, group) => sum + group.count, 0)
    lines.push(
      `- …and ${rest.length} more rule${rest.length === 1 ? '' : 's'} (${more} finding${more === 1 ? '' : 's'})`,
    )
  }
  return lines
}

/**
 * The lines a tool result gets for the findings: nothing when there are none, else a header and,
 * under the artboard's label (`label(finding)`) when there are several, its
 * {@link findingGroupLines}.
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
    lines.push(...findingGroupLines(list, limit))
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
