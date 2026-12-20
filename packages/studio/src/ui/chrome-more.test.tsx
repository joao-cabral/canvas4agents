import { MenuItem, usePopover } from 'canvas4agents/react'
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ActionsPill, CanvasPill } from './chrome.js'

// A narrow Studio puts Preview, Settings, Export and the agent's status behind one "⋯" button:
// they must stay one click away, and the menu must close like any other.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  document.body.innerHTML = ''
})

function Pill({ narrow, onPlay }: { narrow: boolean; onPlay: () => void }) {
  const main = useRef<HTMLElement>(null)
  const menu = usePopover()
  return (
    <main ref={main}>
      <ActionsPill
        exportMenu={<button type="button">Export</button>}
        folder="/site"
        history={{ canUndo: true, canRedo: false, onStep: () => {} }}
        main={main}
        more={
          narrow
            ? {
                menu,
                items: (
                  <MenuItem
                    onSelect={() => {
                      menu.setOpen(false)
                      onPlay()
                    }}
                  >
                    Preview
                  </MenuItem>
                ),
              }
            : undefined
        }
        sidePanel={null}
        status="connected"
      />
    </main>
  )
}

const more = () => container.querySelector<HTMLButtonElement>('[data-c4a-more]')
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const buttonNamed = (name: string) =>
  [...container.querySelectorAll('button')].find((button) => button.textContent === name)

describe('the "⋯" menu', () => {
  test('a wide Studio shows Export and the agent in the bar, with no "⋯"', () => {
    act(() => root.render(<Pill narrow={false} onPlay={() => {}} />))
    expect(more()).toBeNull()
    expect(buttonNamed('Export')).toBeDefined()
    expect(container.querySelector('.c4a-studio-agent')).not.toBeNull()
  })

  test('a narrow one moves them behind "⋯", which opens a menu with them', () => {
    act(() => root.render(<Pill narrow onPlay={() => {}} />))
    expect(buttonNamed('Export')).toBeUndefined()
    expect(container.querySelector('.c4a-studio-agent')).toBeNull()
    expect(more()?.getAttribute('aria-expanded')).toBe('false')
    expect(menu()).toBeNull()

    act(() => more()?.click())
    expect(more()?.getAttribute('aria-expanded')).toBe('true')
    expect(menu()?.getAttribute('aria-label')).toBe('More')
    expect(menu()?.textContent).toContain('Preview')
    // The agent's status goes with them, in full.
    expect(menu()?.querySelector('.c4a-studio-agent')).not.toBeNull()
  })

  test('choosing an item runs it and closes the menu', () => {
    const onPlay = vi.fn()
    act(() => root.render(<Pill narrow onPlay={onPlay} />))
    act(() => more()?.click())
    const item = [...(menu()?.querySelectorAll('[role^="menuitem"]') ?? [])].find((element) =>
      element.textContent?.includes('Preview'),
    ) as HTMLElement
    act(() => item.click())
    expect(onPlay).toHaveBeenCalledOnce()
    expect(menu()).toBeNull()
  })

  test('Escape and a second click on "⋯" close it', () => {
    act(() => root.render(<Pill narrow onPlay={() => {}} />))
    act(() => more()?.click())
    act(() => {
      menu()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(menu()).toBeNull()
    act(() => more()?.click())
    expect(menu()).not.toBeNull()
    act(() => more()?.click())
    expect(menu()).toBeNull()
  })
})

describe('the view toggle', () => {
  const switcher = {
    items: [{ id: 'home', label: 'Home', name: 'Home' }],
    currentId: 'home',
    onChoose: () => {},
  }
  const switchers = { files: switcher, artboards: switcher }
  const toggle = () => container.querySelector('.c4a-studio-view-toggle')

  test('sits in the switchers\' pill, and leaves it for "⋯" in the narrowest Studio', () => {
    act(() =>
      root.render(<CanvasPill mode="canvas" onModeChange={() => {}} switchers={switchers} />),
    )
    expect(toggle()).not.toBeNull()
    act(() =>
      root.render(
        <CanvasPill
          maxWidth={176}
          mode="canvas"
          onModeChange={() => {}}
          switchers={switchers}
          viewToggle={false}
        />,
      ),
    )
    expect(toggle()).toBeNull()
    expect(container.querySelector<HTMLElement>('[role="toolbar"]')?.style.maxWidth).toBe('176px')
  })
})
