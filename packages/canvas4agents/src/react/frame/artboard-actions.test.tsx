// biome-ignore lint/correctness/noNodejsModules: the test reads the style sheet (Node only).
import { readFileSync } from 'node:fs'
// biome-ignore lint/correctness/noNodejsModules: the test reads the style sheet (Node only).
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { ArtboardFrame, type ArtboardFrameProps } from './artboard-frame.js'

// The actions bar of an artboard's header belongs to that artboard: it shows for the selected
// one, or while the pointer or the focus is on an artboard's own header. Focus inside another
// artboard's page (its iframe, the still's wake button) showed that artboard's bar too: with a
// narrow header the bar wraps above the name, in the gap under the row next to it, and read as
// the selected artboard's bar drawn at the bottom of the row.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const css = readFileSync(
  resolve(process.cwd(), 'packages/canvas4agents/src/react/styles.css'),
  'utf8',
)

let root: Root
let container: HTMLDivElement
let style: HTMLStyleElement

beforeEach(() => {
  style = document.createElement('style')
  style.textContent = css
  document.head.append(style)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  style.remove()
})

const frame = (id: string, extra: Partial<ArtboardFrameProps> = {}) => (
  <ArtboardFrame
    actions={<button type="button">Delete</button>}
    frameHtml=""
    frameKey={0}
    height={500}
    id={id}
    left={0}
    live={false}
    name={id}
    onEvent={() => {}}
    register={() => {}}
    viewport="desktop"
    width={1500}
    {...extra}
  />
)

const actionsShown = (id: string) => {
  const actions = container.querySelector(`[data-artboard-id="${id}"] .c4a-artboard-actions`)
  return actions ? getComputedStyle(actions).display !== 'none' : false
}

describe('the actions of an artboard header', () => {
  test('show for the selected artboard, not for one whose page has the focus', () => {
    act(() =>
      root.render(
        <>
          {frame('capa-a', { selected: true })}
          {frame('a2', { top: 980 })}
        </>,
      ),
    )
    expect(actionsShown('capa-a')).toBe(true)
    expect(actionsShown('a2')).toBe(false)
    // Focus inside A2's page (its still's wake button, as an iframe would have it).
    act(() => container.querySelector<HTMLElement>('[data-artboard-id="a2"] .c4a-still')?.focus())
    expect(
      document.activeElement?.closest('[data-artboard-id]')?.getAttribute('data-artboard-id'),
    ).toBe('a2')
    expect(actionsShown('a2')).toBe(false)
    expect(actionsShown('capa-a')).toBe(true)
  })

  test('show while the artboard’s own header has the focus', () => {
    act(() => root.render(frame('a2')))
    act(() => container.querySelector<HTMLElement>('.c4a-artboard-name')?.focus())
    expect(actionsShown('a2')).toBe(true)
  })

  test('the style sheet shows them for the header, never for the whole artboard', () => {
    const selectors = [...css.matchAll(/([^{}]+)\{[^}]*display:\s*flex[^}]*\}/g)]
      .map((match) => (match[1] as string).trim())
      .filter((selector) => selector.endsWith('.c4a-artboard-actions'))
      .flatMap((selector) => selector.split(',').map((part) => part.trim()))
    expect(selectors.length).toBeGreaterThan(0)
    for (const selector of selectors) {
      expect(selector).not.toMatch(/\.c4a-artboard:(hover|focus-within)/)
    }
  })
})
