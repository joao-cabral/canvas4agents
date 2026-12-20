import { describe, expect, it } from 'vitest'
import {
  type DesignFinding,
  DesignFindings,
  findingLines,
  locateFindings,
  plainMessage,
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
    // Line 4 holds <header> and its <h1>: the header, only near the finding.
    expect(placed.map((entry) => entry.approximate)).toEqual([
      undefined,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })

  it('takes the innermost element around a line with no start tag', () => {
    const html = '<body><div>\n<p>one\ntwo</p>\n</div></body>'
    expect(locateFindings(html, [finding({ line: 3 })])[0]?.nodeId).toBe('0.0')
  })
})

describe('locateFindings on a page written on one line', () => {
  // Agents often write the whole HTML on one line: line 1 then holds every element.
  const ONE_LINE =
    '<!doctype html><html><head><style>.a{color:#aaa}</style></head><body><header><h1>Title</h1></header><main><p class="a">One</p><p class="a">Two</p><button class="cta">Go</button></main></body></html>'
  const columnOf = (text: string) => ONE_LINE.indexOf(text) + 1

  it('finds the element by snippet, nearest the column when it repeats', () => {
    const placed = locateFindings(ONE_LINE, [
      finding({ line: 1, snippet: '<button class="cta">' }),
      finding({ line: 1, column: columnOf('<p class="a">Two'), snippet: '<p class="a">' }),
      finding({ line: 1, snippet: '<p class="a">' }),
      finding({ line: 1, snippet: '<h1>Title</h1>   ' }),
      finding({ snippet: 'Two</p><button   class="cta">Go…' }),
    ])
    expect(placed.map(({ nodeId, approximate }) => ({ nodeId, approximate }))).toEqual([
      { nodeId: '1.2', approximate: undefined },
      { nodeId: '1.1', approximate: undefined },
      // Twice on the line and no column: the first, only near.
      { nodeId: '1.0', approximate: true },
      { nodeId: '0.0', approximate: undefined },
      // Spans two elements: the one that holds both.
      { nodeId: '1', approximate: undefined },
    ])
  })

  it('takes the element at the column without a snippet', () => {
    const [placed] = locateFindings(ONE_LINE, [
      finding({ line: 1, column: columnOf('Go</button>') }),
    ])
    expect(placed?.nodeId).toBe('1.2')
    expect(placed?.approximate).toBeUndefined()
  })

  it('leaves a line alone when only the body holds its elements', () => {
    const [placed] = locateFindings(ONE_LINE, [finding({ line: 1 })])
    expect(placed?.nodeId).toBeUndefined()
    expect(findingLines([placed as DesignFinding])).toContain('- warning rule: Message (line 1)')
  })

  it('places a line of siblings at their parent, only near', () => {
    const html = '<body>\n<ul>\n<li>a</li><li>b</li>\n</ul>\n</body>'
    const [placed] = locateFindings(html, [finding({ line: 3 })])
    expect(placed).toMatchObject({ nodeId: '0', approximate: true })
    expect(findingLines([placed as DesignFinding])[1]).toBe(
      '- warning rule: Message (around element 0)',
    )
  })
})

describe('locateFindings with a linter that describes instead of quoting the source', () => {
  // Impeccable's detect gives a line but no column, and a snippet such as
  // `9px functional text "Lorem ipsum" (below 11px floor)`: the quoted text, the tag a finding
  // names and the tag its rule implies tell apart the elements of a line.
  const HTML = [
    '<!doctype html><html><head><style>.t{font-size:9px}</style></head>',
    '<body><h1>Title</h1>',
    '<p class="t">Lorem ipsum dolor</p><p class="t">Second &amp; <b>bold</b> one</p>',
    '<nav><a href="#">Home</a><button>Go</button></nav>',
    '<p class="t">Twice</p><p class="t">Twice</p>',
    '</body></html>',
  ].join('\n')
  const at = (extra: Partial<DesignFinding>) => {
    const [placed] = locateFindings(HTML, [finding(extra)])
    return { nodeId: placed?.nodeId, approximate: placed?.approximate }
  }

  it('finds the element whose text the snippet or message quotes', () => {
    const snippet = (text: string) => `9px functional text "${text}" (below 11px floor)`
    expect(at({ line: 3, snippet: snippet('Lorem ipsum dolor') })).toEqual({
      nodeId: '1',
      approximate: undefined,
    })
    // Its own text, without the child's, and with entities decoded.
    expect(at({ line: 3, snippet: snippet('Second & one') })).toEqual({
      nodeId: '2',
      approximate: undefined,
    })
    expect(at({ line: 3, snippet: snippet('bold') })).toEqual({
      nodeId: '2.0',
      approximate: undefined,
    })
    expect(at({ line: 3, message: 'Small text: “Lorem ipsum…”' })).toEqual({
      nodeId: '1',
      approximate: undefined,
    })
    // The same text twice on the line: the first, only near.
    expect(at({ line: 5, snippet: snippet('Twice') })).toEqual({ nodeId: '4', approximate: true })
  })

  it('picks by the tag the finding gives, names or its rule implies', () => {
    expect(at({ line: 4, tag: 'button' })).toEqual({ nodeId: '3.1', approximate: undefined })
    expect(at({ line: 4, rule: 'tiny-link' })).toEqual({ nodeId: '3.0', approximate: undefined })
    expect(at({ line: 4, snippet: '<button> with no label' })).toEqual({
      nodeId: '3.1',
      approximate: undefined,
    })
    // Two <p> and nothing else to go by: the element that holds them is the body, so none.
    expect(at({ line: 3, tag: 'p' }).nodeId).toBeUndefined()
  })

  it('does not use a line past the end of the HTML, and still finds quoted text', () => {
    expect(at({ line: 15 }).nodeId).toBeUndefined()
    expect(at({ line: 15, snippet: '9px functional text "Lorem ipsum dolor"' })).toEqual({
      nodeId: '1',
      approximate: undefined,
    })
  })
})

describe('plainMessage', () => {
  it('turns dashes used as punctuation into a colon or commas, and collapses whitespace', () => {
    expect(plainMessage('Low contrast — text is hard to read')).toBe(
      'Low contrast: text is hard to read',
    )
    expect(plainMessage('Gradient text – decorative — not meaningful ')).toBe(
      'Gradient text: decorative, not meaningful',
    )
    expect(plainMessage('Ratio 2.1:1—below 4.5:1')).toBe('Ratio 2.1:1, below 4.5:1')
    expect(plainMessage('Use 4–5 sizes,  — not 9\n\tsizes —')).toBe('Use 4–5 sizes, not 9 sizes')
    expect(plainMessage('— Leading dash')).toBe('Leading dash')
  })

  it('cleans the messages of located findings and of the store', () => {
    expect(locateFindings('<p>x</p>', [finding({ message: 'A — b' })])[0]?.message).toBe('A: b')
    const store = new DesignFindings()
    store.set('p', 'main', ['home'], [finding({ message: '  A  —  b ' })])
    expect(store.of('p', 'main').home?.[0]?.message).toBe('A: b')
  })
})

describe('findingLines', () => {
  it('groups a repeated rule with its count, an example and the first element', () => {
    const many = [
      ...Array.from({ length: 30 }, (_, index) =>
        finding({ rule: 'tiny-text', message: `Text ${index} under 12px`, nodeId: `${index}` }),
      ),
      finding({ rule: 'low-contrast', severity: 'error', message: 'Hard to read', line: 4 }),
      ...Array.from({ length: 10 }, (_, index) =>
        finding({ rule: `rule-${index}`, severity: 'info', message: 'Note' }),
      ),
    ]
    const lines = findingLines(many)
    expect(lines).toEqual([
      'Design check: 41 findings. Fix them with canvas_apply unless the brief or the user wants it so.',
      '- error low-contrast: Hard to read (line 4)',
      '- warning tiny-text ×30: Text 0 under 12px (first element 0)',
      '- info rule-0: Note',
      '- info rule-1: Note',
      '- info rule-2: Note',
      '- info rule-3: Note',
      '- info rule-4: Note',
      '- info rule-5: Note',
      '- …and 4 more rules (4 findings)',
    ])
  })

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
