import { describe, expect, it } from 'vitest'
import { checkHtml, cornerFindings } from './design-rules.js'

const page = (body: string, css = '') =>
  `<html><head><title>🚀 Acme</title><style>${css}</style></head><body>${body}</body></html>`
const rules = (html: string) => checkHtml(html).map(({ rule, nodeId }) => [rule, nodeId])

describe('checkHtml', () => {
  // An emoji that stands for an icon is flagged; one in a sentence or a reaction count is content.
  it('tells emoji icons from emoji in the text', () => {
    expect(
      rules(page('<a>🚀 Deals</a><div>💰</div><button>☎️</button><p>Thanks 🎉 all</p>')),
    ).toEqual([
      ['emoji-icon', '0'],
      ['emoji-icon', '1'],
      ['emoji-icon', '2'],
    ])
    expect(
      rules(page('<button>👍 12</button><p>🎉 We did it</p><li>✓ Done</li><b>★ 4.8</b>')),
    ).toEqual([])
  })

  it('finds placeholder content and stock phrases, not words that only look alike', () => {
    expect(
      rules(
        page(
          '<p>John Doe</p><p>Lorem ipsum dolor</p><p>[Company Name]</p><h1>Potencialize suas vendas</h1><p>Unlock the power of data</p>',
        ),
      ),
    ).toEqual([
      ['placeholder-content', '0'],
      ['placeholder-content', '1'],
      ['placeholder-content', '2'],
      ['cliche-copy', '3'],
      ['cliche-copy', '4'],
    ])
    expect(rules(page('<p>John Doerr</p><p>Unlock the door</p><p>acme of skill</p>'))).toEqual([])
  })

  it('finds colored glows in styles and rules, not neutral shadows or focus rings', () => {
    const glows = checkHtml(
      page(
        '<div style="box-shadow: 0 8px 24px rgba(99, 102, 241, .35)"></div>',
        '.cta{box-shadow:0 1px 2px #0002, 0 0 32px hsl(265 90% 60% / 50%)}',
      ),
    )
    expect(glows).toEqual([
      expect.objectContaining({ rule: 'colored-glow', selector: '.cta' }),
      expect.objectContaining({ rule: 'colored-glow', nodeId: '0' }),
    ])
    expect(
      rules(
        page(
          '<i style="box-shadow:0 8px 24px rgba(0,0,0,.4)"></i><i style="box-shadow:0 0 0 3px #3b82f6"></i><i style="box-shadow:inset 0 0 40px #3b82f6"></i>',
        ),
      ),
    ).toEqual([])
  })
})

describe('cornerFindings', () => {
  it('says the radius to use', () => {
    expect(cornerFindings([{ path: '0.1', outer: 16, distance: 8, inner: 16 }])).toEqual([
      {
        rule: 'nested-radius',
        severity: 'warning',
        nodeId: '0.1',
        message:
          'Corner radius 16px sits 8px inside a 16px corner: use 8px (outer radius minus the distance), so both curves share a center',
      },
    ])
  })
})
