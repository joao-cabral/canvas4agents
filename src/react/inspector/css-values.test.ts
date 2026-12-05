import { describe, expect, test } from 'vitest'
import { diffDeclarations, normalizeLength, parseDeclarations } from './css-values.js'

// The Code tab saves the diff of the typed text: a wrong parse deletes or corrupts the element's
// CSS without warning (the declaration "disappears" and becomes `null` in applyStyle).
describe('Code tab: text ↔ declarations', () => {
  test('what a person types becomes declarations, without breaking url() or quotes', () => {
    expect(
      parseDeclarations(`color: red
        background-image: url("data:image/png;base64,AAA;BBB");
        font-family: "A;B", serif;  /* comment: x */
        junk without a colon;
        PADDING : 8px 4px;
        width: ;
        content: "}"`),
    ).toEqual({
      color: 'red',
      'background-image': 'url("data:image/png;base64,AAA;BBB")',
      'font-family': '"A;B", serif',
      padding: '8px 4px',
    })
  })

  test('the diff removes what left the text and sends only what changed', () => {
    const before = { color: 'red', padding: '8px', margin: '0px' }
    const after = parseDeclarations('color: blue; padding: 8px; gap: 4px')
    expect(diffDeclarations(before, after)).toEqual({ margin: null, color: 'blue', gap: '4px' })
    expect(diffDeclarations(before, before)).toEqual({})
  })
})

describe('normalizeLength', () => {
  test.each([
    ['24', {}, '24px'],
    [' 1.50 ', { defaultUnit: '' }, '1.5'],
    ['50%', {}, '50%'],
    ['2REM', {}, '2rem'],
    ['auto', {}, 'auto'],
    ['auto', { keywords: [] }, null],
    ['var(--gap)', {}, 'var(--gap)'],
    ['calc(100% - 8px)', {}, 'calc(100% - 8px)'],
    ['12parsecs', {}, null],
    ['red', {}, null],
    ['var(--x); color: red', {}, null],
  ])('%s → %s', (input, options, expected) => {
    expect(normalizeLength(input, options)).toBe(expected)
  })
})
