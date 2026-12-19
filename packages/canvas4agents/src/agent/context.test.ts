import { describe, expect, it } from 'vitest'
import { callLabel, createLabel, editLabel, thingOf } from './activity.js'
import { contextNote } from './context.js'
import { ELEMENT_HTML_LIMIT, elementAt } from './element.js'

// A chat note is what the agent sees of the user's pointing: it must name the artboard by the id
// the tools take, and say which tool comes next. A wrong id or tool name sends the agent to the
// wrong artboard or to a tool that does not exist.

describe('contextNote', () => {
  it('turns an artboard into a note naming it and its id', () => {
    const note = contextNote({ type: 'artboard', artboard: 'pricing-bold', name: 'Pricing · Bold' })
    expect(note?.title).toBe('Artboard Pricing · Bold')
    expect(note?.text).toMatch(/"Pricing · Bold" \(id pricing-bold\)/)
    expect(note?.text).toMatch(/Read it with canvas_describe or canvas_read/)
  })

  it('turns a selected element into a note with its nodeId, selector and capped HTML', () => {
    const note = contextNote({
      type: 'element',
      artboard: 'home',
      name: 'Home',
      nodeId: '1.0.2',
      tag: 'button',
      selector: 'main > button',
      html: 'x'.repeat(ELEMENT_HTML_LIMIT + 10),
    })
    expect(note?.title).toBe('Home: main > button')
    expect(note?.text).toMatch(/nodeId "1\.0\.2" \(`main > button`\)/)
    expect(note?.text.length ?? 0).toBeLessThan(ELEMENT_HTML_LIMIT + 300)
  })

  it('turns a comment into a note with its id and target', () => {
    const note = contextNote({
      type: 'comment',
      artboard: 'home',
      name: 'Home',
      commentId: 'c1',
      nodeId: '0',
      tag: 'h1',
      text: 'Fresh coffee',
      message: 'Make it bigger',
    })
    expect(note?.title).toBe('Comment on Home')
    expect(note?.text).toMatch(/Comment c1 .*<h1> .*"0" \("Fresh coffee"\):\n\nMake it bigger/s)
    expect(note?.text).toMatch(/canvas_reply_comment/)
  })

  it('names the file of the artboard when there is one', () => {
    const note = contextNote({
      type: 'artboard',
      file: 'Landing',
      artboard: 'landing:home',
      name: 'Home',
    })
    expect(note?.text).toMatch(/"Home" \(id landing:home\) in the file "Landing"/)
  })

  it('turns a kept proposal into a note naming its group and the deleted ones', () => {
    const note = contextNote({
      type: 'choice',
      file: 'Landing',
      artboard: 'landing:pricing-proposal-a',
      name: 'Proposal A',
      group: 'Pricing',
      removed: ['Proposal B'],
    })
    expect(note?.title).toBe('Kept Proposal A')
    expect(note?.text).toMatch(
      /group "Pricing"; the other proposal \(Proposal B\) was deleted\. Continue from this one/,
    )
  })

  it('turns a project component into a note with its variant and reference HTML', () => {
    const note = contextNote({
      type: 'component',
      file: 'Components',
      artboard: 'components:buttons',
      name: 'Buttons',
      component: 'Button',
      variant: 'primary',
      html: '<button data-component="Button">Go</button>',
    })
    expect(note?.title).toBe('Component Button (primary)')
    expect(note?.text).toMatch(
      /component "Button", variant "primary", defined in artboard "Buttons"/,
    )
    expect(note?.text).toMatch(/\n\n<button data-component="Button">Go<\/button>$/)
  })

  it('uses the host tool names', () => {
    const note = contextNote(
      { type: 'element', artboard: 'home', nodeId: '0', tag: 'h1' },
      { tools: { apply: 'apply_operations' }, canvasName: 'the editor' },
    )
    expect(note?.text).toMatch(/Pass the nodeId to apply_operations/)
    expect(note?.text).toMatch(/of the editor:/)
  })

  it('adds nothing for incomplete items', () => {
    expect(contextNote({ type: 'artboard', artboard: '' })).toBeUndefined()
    expect(
      contextNote({ type: 'comment', artboard: 'a', commentId: 'c', message: '' }),
    ).toBeUndefined()
    expect(contextNote({ type: 'choice', artboard: 'a', group: '' })).toBeUndefined()
  })
})

describe('elementAt', () => {
  const PAGE = `<!doctype html><html><head><title>x</title></head><body>
<header id="top"><nav><a href="/">Home</a><a href="/b">B</a></nav></header>
<main><p>One</p><p>Two <b>bold</b></p></main>
</body></html>`

  it('returns the element as written, with a selector that finds it', () => {
    const second = elementAt(PAGE, '1.1')
    expect(second).toEqual({
      html: '<p>Two <b>bold</b></p>',
      selector: 'main > p:nth-of-type(2)',
      tag: 'p',
    })
    expect(elementAt(PAGE, '0.0.1')?.selector).toBe('#top > nav > a:nth-of-type(2)')
  })

  it('counts paths from the body, and from the root of a fragment', () => {
    expect(elementAt(PAGE, '')?.tag).toBe('body')
    expect(elementAt('<section><h1>Hi</h1></section>', '0.0')?.html).toBe('<h1>Hi</h1>')
    expect(elementAt(PAGE, '9')).toBeUndefined()
  })

  it('escapes ids a selector cannot hold as written', () => {
    expect(elementAt('<div id="1st"><p id="a:b">x</p></div>', '0')?.selector).toBe('#\\31 st')
    expect(elementAt('<div id="1st"><p id="a:b">x</p></div>', '0.0')?.selector).toBe('#a\\:b')
  })

  it('cuts long HTML', () => {
    const html = `<div>${'x'.repeat(100)}</div>`
    expect(elementAt(html, '0', 20)?.html).toHaveLength(20)
  })
})

describe('activity labels', () => {
  it('name elements by tag, or by class or id when the tag says little', () => {
    expect(thingOf('button', '.cta')).toBe('button')
    expect(thingOf('div', '.grid > .pricing-card')).toBe('pricing card')
    expect(thingOf('section', '#heroBanner')).toBe('hero banner')
    expect(thingOf('div', 'div')).toBe('element')
    expect(thingOf('h2')).toBe('heading')
  })

  it('say what an apply does', () => {
    expect(
      editLabel([{ op: 'setText', selector: 'button', content: 'x' }], [{ tag: 'button' }], 'Home'),
    ).toBe('Writing the button')
    expect(editLabel([{ op: 'appendCss', content: 'a{}' }], [], 'Home')).toBe('Styling Home')
    expect(
      editLabel(
        [
          { op: 'remove', nodeId: '0.1' },
          { op: 'append', selector: 'ul', content: '<li>x</li>' },
          { op: 'setText', selector: 'h1', content: 'x' },
        ],
        [{ tag: 'img' }],
        'Home',
      ),
    ).toBe('Removing the image (+2)')
  })

  it('name the other calls', () => {
    expect(callLabel('describe', 'Home')).toEqual({ action: 'look', label: 'Looking at Home' })
    expect(callLabel('reply').action).toBe('reply')
    expect(createLabel(undefined, ['Pricing'])).toBe('Creating Pricing')
    expect(createLabel('Hero', ['A', 'B'])).toBe('Creating Hero')
  })
})
