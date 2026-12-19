// A project's design brief: DESIGN.md (the design system and its decisions) and PRODUCT.md (the
// product, its users and voice) at the project root. The tools hand the agent a short summary so
// it follows the brief instead of inventing a style. Pure: reading the files is the host's job
// (`findDesignContext` in @canvas4agents/workspace).

/** The brief files, at the project root. */
export const BRIEF_FILES = ['DESIGN.md', 'PRODUCT.md'] as const
/** Characters of a brief's summary at most. */
export const BRIEF_SUMMARY_LIMIT = 2400

/** Sections whose text the summary keeps first: tokens and visual rules. */
const KEY_SECTIONS =
  /colou?r|token|typograph|font|brand|palette|theme|spacing|layout|shape|radius|mood|constraint|do'?s/i

export interface BriefSummary {
  /** Where the file is (an absolute path on disk). */
  readonly path: string
  readonly bytes: number
  /** The `##` headings in order. */
  readonly sections: readonly string[]
  /** The frontmatter (machine-readable tokens) and the key sections, capped. */
  readonly summary: string
  readonly truncated: boolean
}

export interface DesignContext {
  readonly design?: BriefSummary
  readonly product?: BriefSummary
}

/**
 * A brief's summary: its YAML frontmatter (tokens in the DESIGN.md format), then the sections that
 * hold visual rules, then the rest, until `limit` characters.
 */
export function summarizeBrief(
  file: string,
  text: string,
  limit = BRIEF_SUMMARY_LIMIT,
): BriefSummary {
  const normalized = text.replace(/\r\n/g, '\n')
  const front = /^---\n([\s\S]*?)\n---\n?/.exec(normalized)
  const body = front ? normalized.slice(front[0].length) : normalized
  const parts = body.split(/^(?=## )/m)
  const intro = parts[0]?.startsWith('## ') ? '' : (parts.shift() ?? '')
  const sections = parts.map((part) => ({
    heading: (part.split('\n')[0] ?? '').replace(/^##\s*/, '').trim(),
    text: part.trim(),
  }))
  const ordered = [
    ...(front ? [`---\n${front[1]}\n---`] : []),
    intro.trim(),
    ...sections
      .filter((section) => KEY_SECTIONS.test(section.heading))
      .map((section) => section.text),
    ...sections
      .filter((section) => !KEY_SECTIONS.test(section.heading))
      .map((section) => section.text),
  ].filter(Boolean)
  let summary = ''
  let truncated = false
  for (const piece of ordered) {
    const next = summary ? `${summary}\n\n${piece}` : piece
    if (next.length > limit) {
      truncated = true
      const room = limit - summary.length - 3
      if (room > 80) summary = `${summary ? `${summary}\n\n` : ''}${piece.slice(0, room - 1)}…`
      break
    }
    summary = next
  }
  return {
    path: file,
    bytes: new TextEncoder().encode(text).length,
    sections: sections.map((section) => section.heading).filter(Boolean),
    summary,
    truncated,
  }
}

/**
 * What a tool says about the brief in a sentence. `setup` names how to write one (a skill the
 * agent has); without it the agent asks the user for the brand.
 */
export function briefLine(context: DesignContext, options: { setup?: string } = {}): string {
  if (context.design) {
    return `Follow the project's design brief ${context.design.path}${context.product ? ` and ${context.product.path}` : ''}: its tokens, components and rules beat your own taste.`
  }
  const setup = options.setup ? `Suggest setting one up first (${options.setup}), or ask` : 'Ask'
  return `This project has no DESIGN.md at its root: do not invent a style. ${setup} the user for the brand.`
}
