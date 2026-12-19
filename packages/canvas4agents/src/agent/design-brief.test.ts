import { describe, expect, it } from 'vitest'
import { briefLine, summarizeBrief } from './design-brief.js'

// The agent reads a short summary instead of the whole DESIGN.md: the tokens and visual rules
// must come first and survive the cap, or it designs against the wrong colors.

const BRIEF = `---
colors:
  primary: "#0f766e"
---
# DESIGN.md · Shop

Intro line.

## Product
A shop for plants.

## Decisions log
- 2026-01-01: no dark mode

## Colors
Primary teal for actions only.

## Typography
Inter 16px body.
`

describe('summarizeBrief', () => {
  it('keeps the frontmatter, the intro and the visual sections first', () => {
    const brief = summarizeBrief('/p/DESIGN.md', BRIEF)
    expect(brief.sections).toEqual(['Product', 'Decisions log', 'Colors', 'Typography'])
    expect(
      brief.summary.startsWith('---\ncolors:\n  primary: "#0f766e"\n---\n\n# DESIGN.md · Shop'),
    ).toBe(true)
    expect(brief.summary.indexOf('## Colors')).toBeLessThan(brief.summary.indexOf('## Product'))
    expect(brief.summary.indexOf('## Typography')).toBeLessThan(
      brief.summary.indexOf('## Decisions log'),
    )
    expect(brief.truncated).toBe(false)
    expect(brief.bytes).toBe(new TextEncoder().encode(BRIEF).length)
  })

  it('caps the summary', () => {
    const long = `${BRIEF}\n## Components\n${'Button rules. '.repeat(400)}`
    const brief = summarizeBrief('/p/DESIGN.md', long, 600)
    expect(brief.summary.length).toBeLessThanOrEqual(600)
    expect(brief.truncated).toBe(true)
  })

  it('says to follow the brief, or not to invent a style without one', () => {
    expect(briefLine({ design: summarizeBrief('/p/DESIGN.md', BRIEF) })).toMatch(
      /^Follow the project's design brief \/p\/DESIGN\.md/,
    )
    expect(briefLine({})).toBe(
      'This project has no DESIGN.md at its root: do not invent a style. Ask the user for the brand.',
    )
    expect(briefLine({}, { setup: 'the brand-setup skill' })).toContain(
      'Suggest setting one up first (the brand-setup skill), or ask the user',
    )
  })
})
