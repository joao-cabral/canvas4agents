import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installTooltips } from './tooltips.js'

// The tooltip takes the element's title away while it shows (or the browser's own tooltip shows
// on top of it) and must give it back; a scoped install must leave the host's elements alone.

let cleanup: (() => void) | undefined

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = `
    <div class="c4a-root"><button title="Undo (⌘Z)" id="undo">↺</button></div>
    <button title="Host button" id="host">H</button>
    <span data-tooltip="Mine" id="own">x</span>`
})

afterEach(() => {
  cleanup?.()
  cleanup = undefined
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const tip = () => document.querySelector<HTMLElement>('.c4a-tooltip')
const over = (id: string) =>
  document.getElementById(id)?.dispatchEvent(new Event('pointerover', { bubbles: true }))
const out = (id: string) =>
  document.getElementById(id)?.dispatchEvent(new Event('pointerout', { bubbles: true }))

describe('installTooltips', () => {
  test('shows the text and the shortcut after a delay, and gives the title back', () => {
    const changes: boolean[] = []
    cleanup = installTooltips(document, { onChange: (shown) => changes.push(shown) })
    over('undo')
    const undo = document.getElementById('undo')
    expect(undo?.hasAttribute('title')).toBe(false)
    expect(tip()?.hasAttribute('data-open')).toBe(false)
    vi.advanceTimersByTime(500)
    expect(tip()?.hasAttribute('data-open')).toBe(true)
    expect(tip()?.firstChild?.textContent).toBe('Undo')
    expect(tip()?.querySelector('kbd')).not.toBeNull()
    out('undo')
    expect(tip()?.hasAttribute('data-open')).toBe(false)
    expect(undo?.getAttribute('title')).toBe('Undo (⌘Z)')
    expect(changes).toEqual([true, false])
  })

  test('a scope leaves elements outside it alone, but not data-tooltip', () => {
    cleanup = installTooltips(document, { scope: '.c4a-root' })
    over('host')
    vi.advanceTimersByTime(500)
    expect(tip()?.hasAttribute('data-open')).toBe(false)
    expect(document.getElementById('host')?.getAttribute('title')).toBe('Host button')
    over('own')
    vi.advanceTimersByTime(500)
    expect(tip()?.textContent).toBe('Mine')
  })

  test('a press hides it and keeps it away from that element', () => {
    cleanup = installTooltips(document)
    over('undo')
    vi.advanceTimersByTime(500)
    document.getElementById('undo')?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    expect(tip()?.hasAttribute('data-open')).toBe(false)
  })

  test('the cleanup removes the tooltip element', () => {
    installTooltips(document)()
    expect(tip()).toBeNull()
  })
})
