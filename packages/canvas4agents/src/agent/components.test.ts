import { describe, expect, it } from 'vitest'
import {
  addedHtml,
  artboardStyles,
  componentName,
  extractComponents,
  type ProjectComponent,
  reuseWarnings,
} from './components.js'

const BUTTONS = `<!doctype html><html><body>
<h1>Buttons</h1>
<div class="row">
  <button data-component="Button" data-variant="primary" class="btn btn-primary" style="padding:8px">Save</button>
  <button data-component="Button" data-variant="secondary" class="btn">Cancel</button>
  <button data-component="Button" data-variant="primary" class="btn">Duplicate primary</button>
  <section data-component="hero">A wireframe, not a project component</section>
</div>
</body></html>`

const CARDS = `<main><article data-component="PricingCard" class="card"><h3>Pro</h3><button data-component="Button" data-variant="primary" class="btn btn-primary">Buy</button></article>
<div data-component="Badge"><span>New</span></div></main>`

describe('componentName', () => {
  it('takes names that start with an uppercase letter, not wireframe kinds', () => {
    expect(componentName(' Button ')).toBe('Button')
    expect(componentName('PricingCard')).toBe('PricingCard')
    for (const value of ['hero', 'sticky-note', '', undefined, '1Button', 'Bad name'])
      expect(componentName(value)).toBe(undefined)
  })
})

describe('extractComponents', () => {
  const components = extractComponents([
    { id: 'buttons', html: BUTTONS },
    { id: 'cards', html: CARDS },
  ])

  it('lists each name with its variants in order, the first element of each as the reference', () => {
    expect(
      components.map((component) => [
        component.name,
        component.variants.map((variant) => variant.variant),
      ]),
    ).toEqual([
      ['Button', ['primary', 'secondary']],
      ['PricingCard', ['default']],
      ['Badge', ['default']],
    ])
    const primary = components[0]?.variants[0]
    expect(primary?.artboard).toBe('buttons')
    expect(primary?.html).toBe(
      '<button data-component="Button" data-variant="primary" class="btn btn-primary" style="padding:8px">Save</button>',
    )
  })

  it('keeps nested components and the source exactly as written', () => {
    const card = components.find((component) => component.name === 'PricingCard')?.variants[0]
    expect(card?.html ?? '').toMatch(
      /^<article data-component="PricingCard" class="card">.*<\/article>$/s,
    )
    expect(card?.html ?? '').toMatch(/data-component="Button"/)
    expect(components.find((component) => component.name === 'Badge')?.variants[0]?.html).toBe(
      '<div data-component="Badge"><span>New</span></div>',
    )
  })

  it('finds nothing without marks', () => {
    expect(extractComponents([{ id: 'a', html: '<button class="btn">x</button>' }])).toEqual([])
  })
})

describe('reuseWarnings', () => {
  const components: ProjectComponent[] = extractComponents([
    { id: 'buttons', html: BUTTONS },
    { id: 'cards', html: CARDS },
  ])

  it('flags styled look-alikes that do not reuse the component', () => {
    const warnings = reuseWarnings(
      '<main><button style="background:blue">Go</button><button class="x">Two</button><a class="btn">Link</a></main>',
      components,
    )
    expect(warnings.length).toBe(1)
    expect(warnings[0] ?? '').toMatch(
      /^3 elements \(<button>…\) look like the project component Button but do not/,
    )
    expect(warnings[0] ?? '').toMatch(/data-component="Button"/)
  })

  it('flags a class that names the component, and one shared with its reference', () => {
    const warnings = reuseWarnings(
      '<div class="pricing-card-pro">x</div><div class="card">y</div><span class="badge">z</span>',
      components,
    )
    expect(warnings.map((line) => /component (\w+)/.exec(line)?.[1])).toEqual([
      'PricingCard',
      'Badge',
    ])
  })

  it('accepts reused components, their insides, and plain elements', () => {
    expect(
      reuseWarnings(
        '<article data-component="PricingCard" class="card"><button class="btn">Buy</button></article><button>Plain</button><p class="lead">Text</p>',
        components,
      ),
    ).toEqual([])
    expect(reuseWarnings('<button class="btn">x</button>', [])).toEqual([])
  })
})

describe('artboardStyles', () => {
  it('keeps the style elements and style sheet links as written, nothing else', () => {
    const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="preconnect" href="https://a.test"><link rel="stylesheet" href="https://a.test/f.css"><style>.btn{color:red}</style></head><body><style>.late{}</style><p>x</p></body></html>`
    expect(artboardStyles(html)).toBe(
      '<link rel="stylesheet" href="https://a.test/f.css">\n<style>.btn{color:red}</style>\n<style>.late{}</style>',
    )
    expect(artboardStyles('<p>No styles</p>')).toBe('')
  })
})

describe('addedHtml', () => {
  it('joins the HTML that operations add, not text, CSS or attributes', () => {
    expect(
      addedHtml([
        { op: 'append', content: '<button>a</button>' },
        { op: 'setText', content: '<button>not html</button>' },
        { op: 'appendCss', content: 'button{}' },
        { op: 'setAttributes' },
        { op: 'replace', content: '<p>b</p>' },
      ]),
    ).toBe('<button>a</button>\n<p>b</p>')
  })
})
