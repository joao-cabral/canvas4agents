import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { CanvasHostProvider } from '../host.js'
import { Popover, usePopover } from '../popover.js'
import { ColorFieldContext } from './color-picker.js'
import { ColorField } from './controls.js'

// The native color picker does not open in some embeds, so the swatch opens a panel in the page.
// A choice there must commit like a typed color, and the panel must survive inside another
// popover (the bubble's color popover), whose outside click would otherwise close both.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
let commits: string[]

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  commits = []
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const COPY = { variables: 'Color variables', noVariables: 'None' }
const SCOPE = {
  copy: {
    label: 'Color picker',
    thisPage: 'This page',
    palette: 'Palette',
    hex: 'Hex color',
    more: 'More',
    moreTitle: 'Open the system color picker',
  },
  pageHtml: () => '<style>h1{color:#808080}</style>',
}

function Field({ value = '#ff0000' }: { value?: string }) {
  return (
    <ColorField
      copy={COPY}
      onCommit={(next) => commits.push(next)}
      title="Text color"
      value={value}
      variables={{ '--brand': '#4f46e5', '--space': '8px' }}
    />
  )
}

function Outer() {
  const outer = usePopover()
  return (
    <>
      <button onClick={() => outer.setOpen(true)} ref={outer.anchor} type="button">
        Open
      </button>
      <Popover anchor={outer.anchor} onOpenChange={outer.setOpen} open={outer.open}>
        <Field />
      </Popover>
    </>
  )
}

function render(node: ReactNode) {
  act(() =>
    root.render(<ColorFieldContext.Provider value={SCOPE}>{node}</ColorFieldContext.Provider>),
  )
}

const swatchButton = () => container.querySelector<HTMLButtonElement>('.c4a-swatch button')
const panel = () => document.querySelector('.c4a-picker')
const pick = (label: string) =>
  act(() => {
    document.querySelector<HTMLButtonElement>(`.c4a-picker-swatch[aria-label="${label}"]`)?.click()
  })

describe('inline color picker', () => {
  test('the swatch opens a panel with the page colors and the palette', () => {
    render(<Field />)
    act(() => swatchButton()?.click())
    expect(panel()).not.toBeNull()
    const labels = [...document.querySelectorAll('.c4a-picker-swatch')].map((swatch) =>
      swatch.getAttribute('aria-label'),
    )
    expect(labels.slice(0, 2)).toEqual(['var(--brand)', '#808080'])
    expect(labels).toContain('#ef4444')
    expect(labels.at(-1)).toBe('transparent')
  })

  test('a swatch commits its value; a variable commits var()', () => {
    render(<Field />)
    act(() => swatchButton()?.click())
    pick('#808080')
    pick('var(--brand)')
    expect(commits).toEqual(['#808080', 'var(--brand)'])
  })

  test('the current color is pressed', () => {
    render(<Field value="#EF4444" />)
    act(() => swatchButton()?.click())
    const pressed = document.querySelector('.c4a-picker-swatch[aria-pressed="true"]')
    expect(pressed?.getAttribute('aria-label')).toBe('#ef4444')
  })

  test('colorPicker native keeps the browser picker', () => {
    render(
      <CanvasHostProvider colorPicker="native">
        <Field />
      </CanvasHostProvider>,
    )
    expect(swatchButton()).toBeNull()
    expect(container.querySelector('label.c4a-swatch input[type="color"]')).not.toBeNull()
  })

  test('systemColorPicker false leaves More out', () => {
    render(
      <CanvasHostProvider systemColorPicker={false}>
        <Field />
      </CanvasHostProvider>,
    )
    act(() => swatchButton()?.click())
    expect(document.querySelector('.c4a-picker-more')).toBeNull()
  })

  test('inside another popover, a click in the panel does not close the outer one', () => {
    render(<Outer />)
    act(() => container.querySelector('button')?.click())
    act(() => document.querySelector<HTMLButtonElement>('.c4a-popover .c4a-swatch button')?.click())
    const swatch = document.querySelector<HTMLButtonElement>(
      '.c4a-picker-swatch[aria-label="#808080"]',
    )
    act(() => {
      swatch?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(document.querySelector('.c4a-popover .c4a-color')).not.toBeNull()
    pick('#808080')
    expect(commits).toEqual(['#808080'])
  })

  test('a bare hex typed in the field gets its "#"', () => {
    render(<Field />)
    const input = container.querySelector<HTMLInputElement>('.c4a-color input.c4a-input')
    if (!input) throw new Error('no field')
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '00ff00')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(commits).toEqual(['#00ff00'])
  })
})
