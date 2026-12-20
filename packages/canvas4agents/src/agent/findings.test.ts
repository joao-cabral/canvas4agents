// biome-ignore lint/correctness/noNodejsModules: the test reads the module's source (Node only).
import { readFileSync } from 'node:fs'
// biome-ignore lint/correctness/noNodejsModules: the test reads the module's source (Node only).
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type DesignFinding, findingGroupLines } from './findings.js'

// A page (the Studio's fix note) groups findings like the tool results without bundling the HTML
// parser: this module imports nothing.

describe('canvas4agents/agent/findings', () => {
  it('imports nothing, so a page bundles no parser for it', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'packages/canvas4agents/src/agent/findings.ts'),
      'utf8',
    )
    expect(source).not.toMatch(/^\s*import\s/m)
    expect(source).not.toMatch(/^export .* from /m)
  })

  it('groups one artboard by rule with the same cap as the tool results', () => {
    const findings: DesignFinding[] = [
      ...Array.from({ length: 6 }, (_, index) => ({
        file: 'main',
        artboard: 'home',
        rule: 'tiny-text',
        severity: 'warning' as const,
        message: 'Small text',
        nodeId: `${index}`,
        approximate: true,
      })),
      ...Array.from({ length: 10 }, (_, index) => ({
        file: 'main',
        artboard: 'home',
        rule: `rule-${index}`,
        severity: 'info' as const,
        message: 'Note',
      })),
    ]
    expect(findingGroupLines(findings)).toEqual([
      '- warning tiny-text ×6: Small text (first around element 0)',
      ...Array.from({ length: 7 }, (_, index) => `- info rule-${index}: Note`),
      '- …and 3 more rules (3 findings)',
    ])
  })
})
