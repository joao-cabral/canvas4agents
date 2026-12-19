import { describe, expect, it } from 'vitest'
import { MAX_PAGE_COLORS, normalizeColor, pageColors, typedColor } from './colors.js'

describe('typedColor', () => {
  it('adds the "#" a bare hex needs', () => {
    expect(typedColor('FF0000')).toBe('#ff0000')
    expect(typedColor(' f00 ')).toBe('#f00')
  })

  it('leaves everything else as typed', () => {
    expect(typedColor('#ff0000')).toBe('#ff0000')
    expect(typedColor('red')).toBe('red')
    expect(typedColor('ff00')).toBe('#ff00')
    expect(typedColor('ff000')).toBe('ff000')
    expect(typedColor('var(--brand)')).toBe('var(--brand)')
  })
})

describe('normalizeColor', () => {
  it('reads hex and rgb as lowercase #rrggbb', () => {
    expect(normalizeColor('#ABC')).toBe('#aabbcc')
    expect(normalizeColor('rgb(255, 0, 16)')).toBe('#ff0010')
    expect(normalizeColor('rgb(255 0 16 / 50%)')).toBe('#ff001080')
    expect(normalizeColor('rgba(0, 0, 0, 1)')).toBe('#000000')
  })

  it('refuses what it cannot read', () => {
    expect(normalizeColor('#abcde')).toBe(undefined)
    expect(normalizeColor('rgb(300, 0, 0)')).toBe(undefined)
    expect(normalizeColor('var(--brand)')).toBe(undefined)
  })
})

describe('pageColors', () => {
  it('lists color variables, then the literal colors the variables do not cover', () => {
    const html =
      '<style>a { color: #4F46E5; background: rgb(255, 255, 255) } p { color: #808080 }</style><p>&#123;</p>'
    const colors = pageColors(html, { '--brand': '#4f46e5', '--space': '8px' })
    expect(colors.variables).toEqual([['--brand', '#4f46e5']])
    expect(colors.literals).toEqual(['#ffffff', '#808080'])
  })

  it('stops at the limit', () => {
    const html = Array.from(
      { length: 40 },
      (_, index) => `#${index.toString(16).padStart(6, '0')}`,
    ).join(' ')
    expect(pageColors(html, {}).literals.length).toBe(MAX_PAGE_COLORS)
  })
})
