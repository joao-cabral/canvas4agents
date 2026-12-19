import { describe, expect, it } from 'vitest'
import {
  type DesignFinding,
  DesignFindings,
  findingLines,
  locateFindings,
} from './design-findings.js'

// A linter names an element by selector or by line; the editor selects it by path. Findings must
// land on the element the linter meant, and the latest check of an artboard replaces the last.

const finding = (extra: Partial<DesignFinding>): DesignFinding => ({
  file: 'main',
  artboard: 'home',
  rule: 'rule',
  severity: 'warning',
  message: 'Message',
  ...extra,
})

const HTML = `<!doctype html>
<html><head><style>p { color: red }</style></head>
<body>
  <header><h1>Title</h1></header>
  <p class="lead">Lead</p>
  <section>
    <p>Inside</p>
  </section>
</body></html>`

describe('locateFindings', () => {
  it('places findings by selector and by line, and leaves the others', () => {
    const placed = locateFindings(HTML, [
      finding({ selector: '.lead' }),
      finding({ line: 4 }),
      finding({ line: 7 }),
      finding({ line: 2 }),
      finding({ selector: '[[bad' }),
      finding({ nodeId: '9' }),
    ])
    expect(placed.map((entry) => entry.nodeId)).toEqual([
      '1',
      '0',
      '2.0',
      undefined,
      undefined,
      '9',
    ])
  })

  it('takes the innermost element around a line with no start tag', () => {
    const html = '<body><div>\n<p>one\ntwo</p>\n</div></body>'
    expect(locateFindings(html, [finding({ line: 3 })])[0]?.nodeId).toBe('0.0')
  })
})

describe('findingLines', () => {
  it('lists the findings under each artboard when there are several', () => {
    expect(findingLines([])).toEqual([])
    const lines = findingLines([
      finding({ message: 'One', nodeId: '1' }),
      finding({ artboard: 'about', severity: 'error', message: 'Two', line: 3 }),
    ])
    expect(lines).toEqual([
      'Design check: 2 findings. Fix them with canvas_apply unless the brief or the user wants it so.',
      'main:home:',
      '- warning rule: One (element 1)',
      'main:about:',
      '- error rule: Two (line 3)',
    ])
  })
})

describe('DesignFindings', () => {
  it('keeps the latest findings per artboard and project', () => {
    const store = new DesignFindings(2)
    store.set('p1', 'main', ['home', 'about'], [finding({}), finding({ artboard: 'about' })])
    store.set('p2', 'main', ['home'], [finding({ message: 'Other project' })])
    expect(Object.keys(store.of('p1', 'main'))).toEqual(['about'])
    expect(store.of('p2', 'main').home?.[0]?.message).toBe('Other project')
    store.set('p2', 'main', ['home'], [])
    expect(store.of('p2', 'main')).toEqual({})
    store.clear('p1', 'main', 'about')
    expect(store.of('p1', 'main')).toEqual({})
  })
})
