import { blockEnd, indexOutside, skipToken, splitList } from '../../export/css.js'

/** Media queries measure `em` and `rem` by the browser's default text size, not the page's. */
const QUERY_EM = 16
const LENGTH = String.raw`(\d*\.?\d+)(px|r?em)`
const FEATURE = new RegExp(String.raw`\(\s*(min|max)-width\s*:\s*${LENGTH}\s*\)`, 'gi')
const WIDTH_FIRST = new RegExp(String.raw`\bwidth\s*(<=?|>=?)\s*${LENGTH}`, 'gi')
const LENGTH_FIRST = new RegExp(String.raw`${LENGTH}\s*(<=?|>=?)\s*width\b`, 'gi')
const MIRROR: Record<string, string> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=' }

/**
 * Widths where the page's own `<style>` rules change its layout, smallest first: each is the first
 * whole px of the wider side, so `max-width: 767px` and `min-width: 768px` are both 768. Linked
 * style sheets are not read, and container queries are left out (they follow a box, not the page).
 */
export function pageBreakpoints(html: string): number[] {
  const found = new Set<number>()
  for (const [, css = ''] of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
    for (const query of mediaQueries(css)) {
      for (const width of queryWidths(query)) if (width > 0) found.add(width)
    }
  }
  return [...found].sort((a, b) => a - b)
}

function mediaQueries(css: string): string[] {
  const queries: string[] = []
  for (let index = 0; index < css.length; ) {
    const skipped = skipToken(css, index)
    if (skipped !== index) {
      index = skipped
      continue
    }
    if (css[index] === '@' && css.slice(index, index + 6).toLowerCase() === '@media') {
      const open = indexOutside(css, '{', index)
      if (open < 0) break
      // An empty block changes nothing (the bridge leaves one after its last mobile style goes).
      if (css.slice(open + 1, blockEnd(css, open)).trim()) {
        queries.push(...splitList(css.slice(index + 6, open)))
      }
      index = open + 1
      continue
    }
    index++
  }
  return queries.filter((query) => !/^\s*(only\s+)?print\b/i.test(query))
}

function queryWidths(query: string): number[] {
  const widths: number[] = []
  for (const [, side, amount, unit] of query.matchAll(FEATURE)) {
    widths.push(edge(side?.toLowerCase() === 'min' ? '>=' : '<=', px(amount, unit)))
  }
  for (const [, operator = '', amount, unit] of query.matchAll(WIDTH_FIRST)) {
    widths.push(edge(operator, px(amount, unit)))
  }
  for (const [, amount, unit, operator = ''] of query.matchAll(LENGTH_FIRST)) {
    widths.push(edge(MIRROR[operator] ?? operator, px(amount, unit)))
  }
  return widths
}

function px(amount = '0', unit = 'px') {
  return Number(amount) * (unit.toLowerCase() === 'px' ? 1 : QUERY_EM)
}

function edge(operator: string, width: number) {
  return operator === '>=' || operator === '<' ? Math.ceil(width) : Math.floor(width) + 1
}
