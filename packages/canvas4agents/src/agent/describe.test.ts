// @vitest-environment node
import { expect, describe as group, it } from 'vitest'
import { describe } from './describe.js'
import { applyOperations } from './operations.js'

const page = `<!doctype html><html><head><title>Morning Roast</title><style>p{}</style></head>
<body>
  <nav><strong>Morning Roast</strong><div><a href="#menu">Menu</a><a href="#visit">Visit</a></div></nav>
  <section class="hero" data-c4a-section="hero">
    <div>
      <div>
        <h1>Small batch coffee, roasted at dawn</h1>
      </div>
      <p>Single-origin beans <b>from farms</b> we visit.</p>
      <a class="button" href="#menu">See the menu</a>
    </div>
    <img src="roast.jpg" alt="Coffee beans">
    <div></div>
    <svg viewBox="0 0 10 10"><path d="M0 0"/></svg>
  </section>
  <script>console.log(1)</script>
  <footer id="visit">Open daily</footer>
</body></html>`

group('describe', () => {
  it('outlines the page with path ids, folding empty wrappers', () => {
    const result = describe(page)
    expect(result.title).toBe('Morning Roast')
    expect(result.truncated).toBe(false)
    expect(result.text).toBe(
      [
        'title: "Morning Roast"',
        '[0] nav',
        '  [0.0] strong "Morning Roast"',
        '  [0.1] div',
        '    [0.1.0] a href="#menu" "Menu"',
        '    [0.1.1] a href="#visit" "Visit"',
        '[1] section.hero data-c4a-section="hero"',
        '  [1.0] div',
        '    [1.0.0.0] h1 "Small batch coffee, roasted at dawn"',
        '    [1.0.1] p "Single-origin beans from farms we visit."',
        '    [1.0.2] a.button href="#menu" "See the menu"',
        '  [1.1] img name="Coffee beans" src="roast.jpg"',
        '  [1.3] svg',
        '[3] footer#visit "Open daily"',
      ].join('\n'),
    )
  })

  it('gives ids that operations accept', () => {
    const { nodes } = describe(page)
    const h1 = nodes[1]?.children[0]?.children[0]
    expect(h1).toMatchObject({ tag: 'h1', id: '1.0.0.0' })
    const result = applyOperations(page, [{ op: 'setText', nodeId: h1?.id, content: 'New' }])
    expect(result.ok && result.html).toContain('<h1>New</h1>')
  })

  it('stops at maxNodes and describes a subtree', () => {
    const capped = describe(page, { maxNodes: 3 })
    expect(capped.count).toBe(3)
    expect(capped.truncated).toBe(true)
    expect(capped.text).toContain('more elements left out')

    const sub = describe(page, { root: '1.0' })
    expect(sub.text.split('\n')[0]).toBe('[1.0] div')
    expect(sub.count).toBe(4)

    const shallow = describe(page, { maxDepth: 0 })
    expect(shallow.text).not.toContain('[0.0]')
    expect(shallow.truncated).toBe(true)
  })

  // The user's drawing is instructions for the agent: one short line it can act on (and remove),
  // not hundreds of path coordinates that would drown the outline.
  it('shows a sketch as its strokes and page box', () => {
    const sketch =
      '<svg data-component="sketch" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;left:120px;top:340px;width:400px;height:200px" viewBox="120 340 400 200"><path d="M130 350L500 520Z" fill="#dc2626"/><path d="M0 0Z"/><path d="M1 1Z"/></svg>'
    const result = describe(
      `<!doctype html><html><body><h1>Hi</h1><p>Text</p>${sketch}</body></html>`,
    )
    expect(result.text.split('\n').at(-1)).toBe('[2] svg sketch: 3 strokes, box 120,340 400×200')
    expect(result.nodes[2]?.sketch).toEqual({
      strokes: 3,
      box: { x: 120, y: 340, width: 400, height: 200 },
    })
    expect(result.text).not.toContain('M130')

    // Without a viewBox, the box comes from its position.
    const styled = describe(
      '<body><svg data-component="sketch" style="position:absolute;left:8px;top:16.4px;width:50px;height:20px"><path d="M0 0Z"/></svg></body>',
    )
    expect(styled.text).toBe('[0] svg sketch: 1 stroke, box 8,16 50×20')
  })

  it('is stable: the same HTML gives the same outline', () => {
    expect(describe(page).text).toBe(describe(page).text)
  })
})
