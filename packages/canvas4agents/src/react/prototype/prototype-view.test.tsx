import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createCanvasCopy } from '../i18n/index.js'
import { type PreviewSizes, PrototypeView } from './prototype-view.js'
import { catchBreakpoint, comparedSizes, compareLayout, type RulerDrag } from './responsive.js'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const HTML = `<html><head><style>
@media (max-width: 767px) { p { color: red } }
</style></head><body><p>Hello</p></body></html>`

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly notify: (entries: unknown[]) => void) {}
      observe() {
        this.notify([{ contentRect: { width: 1400, height: 800 } }])
      }
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

function render(initialView?: PreviewSizes) {
  act(() =>
    root.render(
      <PrototypeView
        copy={createCanvasCopy('en')}
        html={HTML}
        name="Home"
        onClose={() => {}}
        {...(initialView ? { initialView } : {})}
      />,
    ),
  )
}

function click(name: string) {
  const button = Array.from(container.querySelectorAll('button')).find(
    (one) => one.textContent === name,
  )
  if (!button) throw new Error(`No button ${name}`)
  act(() => button.click())
}

const slider = () => container.querySelector('[role="slider"]')
const frames = () => Array.from(container.querySelectorAll('iframe'))

describe('PrototypeView at other widths', () => {
  test('the ruler goes to a breakpoint and to a common width without reloading the page', () => {
    render()
    expect(slider()).toBeNull()
    const [page] = frames()
    click('Ruler')
    expect(slider()?.getAttribute('aria-valuenow')).toBe('1280')
    click('768')
    expect(slider()?.getAttribute('aria-valuenow')).toBe('768')
    expect(container.querySelector('[aria-label="Layout changes at 768 px"]')).not.toBeNull()
    expect(frames()).toEqual([page])
    expect(page?.style.width).toBe('768px')
  })

  test('the arrow keys move the width and stop at the ends', () => {
    render()
    click('Ruler')
    const press = (key: string, shiftKey = false) =>
      act(() => {
        slider()?.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true }))
      })
    press('ArrowLeft')
    expect(slider()?.getAttribute('aria-valuenow')).toBe('1279')
    press('ArrowRight', true)
    expect(slider()?.getAttribute('aria-valuenow')).toBe('1280')
    press('Home')
    expect(slider()?.getAttribute('aria-valuenow')).toBe('320')
  })

  test('side by side shows every screen, and a width opens in the ruler', () => {
    render()
    click('Side by side')
    expect(frames().map((frame) => frame.style.width)).toEqual([
      '390px',
      '768px',
      '1024px',
      '1280px',
    ])
    click('390px')
    expect(slider()?.getAttribute('aria-valuenow')).toBe('390')
  })

  test('the arrows go through the artboards, except on the ruler, where they change the width', () => {
    const steps: number[] = []
    const at = (width: number, index: number) =>
      act(() =>
        root.render(
          <PrototypeView
            copy={createCanvasCopy('en')}
            html={HTML}
            initialView="ruler"
            name="Home"
            onClose={() => {}}
            pages={{ index, count: 3, onStep: (by) => steps.push(by) }}
            width={width}
          />,
        ),
      )
    const press = (target: Element | null, key: string) =>
      act(() => {
        target?.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        )
      })
    at(1440, 0)
    const dialog = container.querySelector('[role="dialog"]')
    expect(document.activeElement).toBe(dialog)
    expect(container.textContent).toContain('1 / 3')
    press(dialog, 'ArrowRight')
    press(dialog, 'ArrowLeft')
    press(slider(), 'Home')
    press(slider(), 'End')
    press(slider(), 'ArrowRight')
    expect(steps).toEqual([1, -1])
    // At the full width, the ruler follows the next artboard's.
    at(1280, 1)
    expect(slider()?.getAttribute('aria-valuenow')).toBe('1280')
  })

  test('it can open on the ruler', () => {
    render('ruler')
    expect(slider()?.getAttribute('aria-valuenow')).toBe('1280')
  })
})

test('side by side takes two rows when that shows the pages larger', () => {
  const sizes = comparedSizes(1280)
  expect(compareLayout(sizes, { width: 998, height: 878 }).rows).toHaveLength(2)
  expect(compareLayout(sizes, { width: 2200, height: 700 }).rows).toHaveLength(1)
})

describe('catchBreakpoint', () => {
  /** The widths shown while the pointer asks for each of `path`, 1 px of width per pointer px. */
  const drag = (start: number, path: number[]) => {
    let state: RulerDrag = { last: start }
    return path.map((raw) => {
      const next = catchBreakpoint(state, raw, [480, 676], 1)
      state = next.drag
      return next.width
    })
  }

  test('pulls the edge in, holds it past the breakpoint and lets go', () => {
    expect(drag(700, [690, 681, 676, 660, 657, 650])).toEqual([690, 676, 676, 676, 657, 650])
    expect(drag(650, [665, 671, 690, 695])).toEqual([665, 676, 676, 695])
  })

  test('catches an edge that jumps over the breakpoint, and the next one too', () => {
    expect(drag(690, [666, 640, 490, 470])).toEqual([676, 640, 490, 480])
  })

  test('a drag that starts on a breakpoint leaves it at once', () => {
    expect(drag(676, [675, 674, 670])).toEqual([675, 674, 670])
  })
})
