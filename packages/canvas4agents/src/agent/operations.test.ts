// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyOperations, type Operation } from './operations.js'

const page = `<!DOCTYPE html>
<html>
<head>
  <title>Shop</title>
  <style>h1 { color: red }</style>
</head>
<body>
  <section id="hero" class="hero">
    <h1>Title</h1>
    <p class="lead">Lead <b>bold</b> text</p>
    <a id="cta" href="#buy" data-c4a-cta="buy">Buy now</a>
    <img src="a.png" alt="A">
  </section>
  <ul class="list"><li>One<li>Two</ul>
  <!-- keep me -->
  <footer CLASS = 'foot' >© 2026</footer >
</body>
</html>`

function ok(operations: Operation[], html = page) {
  const result = applyOperations(html, operations)
  if (!result.ok) throw new Error(result.message)
  return result
}

describe('applyOperations', () => {
  it('changes only the target and keeps every other byte', () => {
    const result = ok([{ op: 'setText', selector: '#cta', content: 'Get it' }])
    expect(result.html).toBe(page.replace('>Buy now<', '>Get it<'))
    expect(result.applied).toEqual([
      { op: 'setText', target: '#cta', matched: 1, tag: 'a', nodeId: '0.2' },
    ])
  })

  it('runs every action', () => {
    const html = ok([
      { op: 'replace', selector: 'h1', content: '<h2>New</h2>' },
      { op: 'setHtml', selector: '.lead', content: 'Plain <i>lead</i>' },
      { op: 'setAttributes', selector: '#cta', attributes: { href: '#now', 'data-x': 'a"b' } },
      { op: 'remove', selector: 'img' },
      { op: 'insertBefore', selector: '#hero', content: '<nav>Nav</nav>' },
      { op: 'insertAfter', selector: '#hero', content: '<hr>' },
      { op: 'prepend', selector: '#hero', content: '<small>Hi</small>' },
      { op: 'append', selector: '#hero', content: '<em>End</em>' },
      { op: 'appendCss', content: '.big { font-size: 2em }' },
    ]).html
    expect(html).toContain('<nav>Nav</nav><section id="hero" class="hero"><small>Hi</small>')
    expect(html).toContain('<h2>New</h2>')
    expect(html).toContain('<p class="lead">Plain <i>lead</i></p>')
    expect(html).toContain('<a id="cta" href="#now" data-c4a-cta="buy" data-x="a&quot;b">')
    expect(html).not.toContain('<img')
    expect(html).toContain('<em>End</em></section><hr>')
    expect(html).toContain('<style>\n.big { font-size: 2em }\n</style></head>')
  })

  it('escapes setText and keeps </style> out of appendCss', () => {
    const html = ok([
      { op: 'setText', selector: 'h1', content: '<b>a & b</b>' },
      { op: 'appendCss', content: 'a::after { content: "</style><script>" }' },
    ]).html
    expect(html).toContain('<h1>&lt;b&gt;a &amp; b&lt;/b&gt;</h1>')
    expect(html).not.toContain('</style><script>')
    expect(html).toContain('\\3c /style>')
  })

  it('targets by nodeId, the path of child indices from <body>', () => {
    const result = ok([{ op: 'setAttributes', nodeId: '0.0', attributes: { class: 'big' } }])
    expect(result.html).toContain('<h1 class="big">Title</h1>')
    expect(result.applied[0]).toMatchObject({ tag: 'h1', nodeId: '0.0' })
  })

  it('removes attributes with null and keeps the rest of the tag', () => {
    const html = ok([
      { op: 'setAttributes', selector: 'footer', attributes: { class: null, role: 'contentinfo' } },
    ]).html
    expect(html).toContain('<footer role="contentinfo" >© 2026</footer >')
  })

  it('handles implied end tags', () => {
    const html = ok([{ op: 'setText', selector: 'li:nth-child(2)', content: 'Deux' }]).html
    expect(html).toContain('<ul class="list"><li>One<li>Deux</ul>')
    const appended = ok([{ op: 'append', selector: 'li:first-child', content: '!' }]).html
    expect(appended).toContain('<li>One!<li>Two')
  })

  it('refuses a target that matches nothing, saying so', () => {
    const result = applyOperations(page, [{ op: 'setText', selector: '#missing', content: 'x' }])
    expect(result).toMatchObject({ ok: false, code: 'no_match', op: 0, found: 0 })
  })

  it('refuses several matches without all, listing them', () => {
    const result = applyOperations(page, [{ op: 'setText', selector: 'li', content: 'x' }])
    expect(result).toMatchObject({ ok: false, code: 'ambiguous', found: 2 })
    if (result.ok) return
    expect(result.matches).toEqual([
      { nodeId: '1.0', tag: 'li', text: 'One' },
      { nodeId: '1.1', tag: 'li', text: 'Two' },
    ])
    expect(result.message).toContain('matched 2 elements')
  })

  it('changes every match with all', () => {
    const result = ok([{ op: 'setText', selector: 'li', content: 'x', all: true }])
    expect(result.html).toContain('<li>x<li>x</ul>')
    expect(result.applied[0]?.matched).toBe(2)
  })

  it('drops nested matches inside a covering change', () => {
    const html = '<body><div class="a"><div class="a">in</div></div></body>'
    expect(ok([{ op: 'setText', selector: '.a', content: 'x', all: true }], html).html).toBe(
      '<body><div class="a">x</div></body>',
    )
  })

  it('is all or nothing: a later failure leaves no partial result', () => {
    const result = applyOperations(page, [
      { op: 'setText', selector: 'h1', content: 'Changed' },
      { op: 'remove', selector: '.nope' },
    ])
    expect(result).toMatchObject({ ok: false, code: 'no_match', op: 1 })
  })

  it('later operations see earlier ones', () => {
    const html = ok([
      { op: 'append', selector: '#hero', content: '<p id="new">New</p>' },
      { op: 'setText', selector: '#new', content: 'Newer' },
    ]).html
    expect(html).toContain('<p id="new">Newer</p></section>')
  })

  it('validates the operation', () => {
    expect(applyOperations(page, [{ op: 'setText', selector: 'h1' }])).toMatchObject({
      code: 'invalid',
    })
    expect(applyOperations(page, [{ op: 'remove', selector: 'h1', nodeId: '0.0' }])).toMatchObject({
      code: 'invalid',
    })
    expect(applyOperations(page, [{ op: 'remove', nodeId: 'a.b' }])).toMatchObject({
      code: 'invalid',
    })
    expect(applyOperations(page, [{ op: 'remove', selector: 'h1[' }])).toMatchObject({
      code: 'invalid',
    })
    expect(applyOperations(page, [{ op: 'setHtml', selector: 'img', content: 'x' }])).toMatchObject(
      { code: 'invalid' },
    )
    expect(
      applyOperations(page, [{ op: 'setAttributes', selector: 'h1', attributes: { 'a b': 'x' } }]),
    ).toMatchObject({ code: 'invalid' })
    expect(
      applyOperations('<body><p>x</p></body>', [{ op: 'appendCss', content: 'p{}' }]),
    ).toMatchObject({ code: 'invalid' })
  })

  it('refuses a result over the size ceiling', () => {
    const result = applyOperations(
      page,
      [{ op: 'append', selector: '#hero', content: 'x'.repeat(200) }],
      { maxHtmlBytes: page.length + 100 },
    )
    expect(result).toMatchObject({ ok: false, code: 'too_large' })
  })

  it('works on fragments without <body>', () => {
    const html = '<div id="a">A</div><div id="b">B</div>'
    expect(ok([{ op: 'setText', nodeId: '1', content: 'C' }], html).html).toBe(
      '<div id="a">A</div><div id="b">C</div>',
    )
  })
})
