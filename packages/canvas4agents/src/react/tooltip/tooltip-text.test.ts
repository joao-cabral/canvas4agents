import { describe, expect, it } from 'vitest'
import { formatKeys, placeTooltip, tooltipContent } from './tooltip-text.js'

describe('tooltipContent', () => {
  it('prefers data-tooltip and its keys over the title', () => {
    expect(tooltipContent({ tooltip: 'Undo', keys: '⌘Z', title: 'Other' })).toEqual({
      text: 'Undo',
      keys: '⌘Z',
    })
  })

  it('splits the shortcut canvas4agents writes at the end of its labels', () => {
    expect(tooltipContent({ title: 'Undo (⌘Z)' })).toEqual({ text: 'Undo', keys: '⌘Z' })
    expect(tooltipContent({ title: 'Select (V)' })).toEqual({ text: 'Select', keys: 'V' })
    expect(tooltipContent({ title: 'Hand (H, or hold Space)' })).toEqual({
      text: 'Hand',
      keys: 'H, or hold Space',
    })
    expect(tooltipContent({ title: 'Back to the canvas (Esc)' })).toEqual({
      text: 'Back to the canvas',
      keys: 'Esc',
    })
  })

  it('keeps words in parentheses that are not a shortcut', () => {
    expect(tooltipContent({ title: 'Button (primary action)' })).toEqual({
      text: 'Button (primary action)',
    })
    expect(tooltipContent({ title: 'Drag to move (hold ⌥/Alt for free position)' })).toEqual({
      text: 'Drag to move (hold ⌥/Alt for free position)',
    })
  })

  it('uses the aria-label only for an element without text of its own', () => {
    expect(tooltipContent({ ariaLabel: 'Export HTML' })).toEqual({ text: 'Export HTML' })
    expect(tooltipContent({ ariaLabel: 'Chat', hasText: true })).toBe(undefined)
    expect(tooltipContent({})).toBe(undefined)
  })
})

describe('formatKeys', () => {
  it('keeps Mac symbols on a Mac and spells them out elsewhere', () => {
    expect(formatKeys('⇧⌘Z', true)).toBe('⇧⌘Z')
    expect(formatKeys('⇧⌘Z', false)).toBe('Ctrl+Shift+Z')
    expect(formatKeys('⌘Z', false)).toBe('Ctrl+Z')
    expect(formatKeys('⇧2', false)).toBe('Shift+2')
    expect(formatKeys('V', false)).toBe('V')
  })
})

describe('placeTooltip', () => {
  const view = { width: 800, height: 600 }
  const size = { width: 100, height: 24 }

  it('goes above an element with room above, centered', () => {
    const place = placeTooltip({ left: 300, top: 550, width: 28, height: 28 }, size, view)
    expect(place).toEqual({ left: 264, top: 520, side: 'top' })
  })

  it('goes below an element at the top of the window', () => {
    const place = placeTooltip({ left: 300, top: 15, width: 28, height: 28 }, size, view)
    expect(place.side).toBe('bottom')
    expect(place.top).toBe(49)
  })

  it('stays inside the window', () => {
    expect(placeTooltip({ left: 2, top: 300, width: 20, height: 20 }, size, view).left).toBe(4)
    expect(placeTooltip({ left: 790, top: 300, width: 20, height: 20 }, size, view).left).toBe(696)
  })
})
