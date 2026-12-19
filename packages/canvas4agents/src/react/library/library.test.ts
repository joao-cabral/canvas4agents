import { describe, expect, it } from 'vitest'
import { describe as outline } from '../../agent/describe.js'
import { DEFAULT_MAX_INSERT_HTML as MAX_INSERT_HTML } from '../../protocol.js'
import { KIND_ATTRIBUTE, LIBRARY, LIBRARY_GROUPS, searchLibrary, TOOLBAR_KINDS } from './library.js'
import { projectInsertables } from './library-insertables.js'

const VOID = new Set([
  'img',
  'input',
  'br',
  'hr',
  'meta',
  'link',
  'source',
  'path',
  'circle',
  'rect',
])

/** Open tags left without their end tag, in order (void and self-closing tags excepted). */
function unclosed(html: string) {
  const stack: string[] = []
  for (const [, slash, name, selfClosing] of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g)) {
    const tag = (name as string).toLowerCase()
    if (slash) {
      expect(stack.pop()).toBe(tag)
    } else if (!selfClosing && !VOID.has(tag)) {
      stack.push(tag)
    }
  }
  return stack
}

describe('LIBRARY', () => {
  it('covers every group with unique kinds and labels', () => {
    expect([...new Set(LIBRARY.map((item) => item.group))]).toEqual([...LIBRARY_GROUPS])
    expect(new Set(LIBRARY.map((item) => item.kind)).size).toBe(LIBRARY.length)
    expect(new Set(LIBRARY.map((item) => item.label)).size).toBe(LIBRARY.length)
    for (const kind of TOOLBAR_KINDS)
      expect(LIBRARY.some((item) => item.kind === kind)).toBeTruthy()
  })

  for (const item of LIBRARY) {
    it(`${item.kind} is one small element the agent can read`, () => {
      expect(item.kind).toMatch(/^[a-z0-9-]+$/)
      expect(item.html.length <= MAX_INSERT_HTML).toBeTruthy()
      expect(unclosed(item.html)).toEqual([])

      const described = outline(`<!doctype html><html><body>${item.html}</body></html>`)
      expect(described.nodes.length).toBe(1)
      const root = described.nodes[0]
      expect(root?.attributes?.[KIND_ATTRIBUTE]).toBe(item.kind)
      expect(described.text).toMatch(new RegExp(`${KIND_ATTRIBUTE}="?${item.kind}`))
    })

    it(`${item.kind} loads nothing from outside the page`, () => {
      const links = [...item.html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map(
        (match) => match[1] ?? '',
      )
      for (const link of links) expect(link).toMatch(/^(#|data:image\/svg\+xml,)/)
      const urls = item.html
        .replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')
        .match(/\b[a-z]+:\/\//gi)
      expect(urls).toBe(null)
      expect(item.html).not.toMatch(/<(script|style|iframe|link)\b|\son[a-z]+=/i)
      expect(item.html).not.toMatch(/data-c4a-node|font-family/)
    })
  }

  it('sends text and images to their editor after inserting', () => {
    const after = (kind: string) => LIBRARY.find((item) => item.kind === kind)?.after
    expect(after('heading-1')).toBe('text')
    expect(after('image')).toBe('image')
    expect(after('avatar')).toBe('image')
    expect(after('hero')).toBe(undefined)
    for (const item of LIBRARY.filter((entry) => entry.group === 'Page blocks')) {
      expect(item.placement).toBe('section')
    }
  })
})

describe('searchLibrary', () => {
  it('matches every word against label, group and keywords', () => {
    expect(searchLibrary('grid 3').map((item) => item.kind)).toEqual(['grid-3'])
    expect(searchLibrary('post-it').some((item) => item.kind === 'sticky-note')).toBeTruthy()
    expect(searchLibrary('PAGE BLOCKS').every((item) => item.group === 'Page blocks')).toBeTruthy()
    expect(searchLibrary('  ').length).toBe(LIBRARY.length)
    expect(searchLibrary('nothing like this')).toEqual([])
  })
})

describe('projectInsertables styles', () => {
  it('gives each preview the style sheets of its artboard', () => {
    const [entry, other] = projectInsertables(
      [
        {
          name: 'Button',
          variants: [
            {
              variant: 'default',
              artboard: 'buttons',
              html: '<button data-component="Button">Go</button>',
            },
            {
              variant: 'ghost',
              artboard: 'plain',
              html: '<button data-component="Button">Go</button>',
            },
          ],
        },
      ],
      { styles: { buttons: '<style>.btn{}</style>' } },
    )
    expect(entry?.preview).toEqual({ width: 480, styles: '<style>.btn{}</style>' })
    expect(other?.preview).toEqual({ width: 480 })
  })
})
