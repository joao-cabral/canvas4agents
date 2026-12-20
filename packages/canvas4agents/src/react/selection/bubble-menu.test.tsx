import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ArtboardNode } from '../../protocol.js'
import { createCanvasCopy } from '../i18n/index.js'
import type { ArtboardCommands } from '../types.js'
import { SelectionBubble } from './selection-bubble.js'

// The toolbar keeps its essential actions; a host's less used ones (Export and its formats) live
// in its ⋯ menu, as a submenu with a way back.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const copy = createCanvasCopy('en')
const node: ArtboardNode = {
  nodeId: 'n1',
  path: '0.1',
  tag: 'div',
  id: '',
  classes: [],
  text: '',
  rect: { x: 0, y: 0, width: 100, height: 40 },
  styles: {},
  inline: {},
  rules: [],
  inherited: [],
  parent: null,
  attributes: {},
  marker: null,
  ancestors: [],
  editableText: false,
  hidden: false,
  locked: false,
  childCount: 0,
}

const commands = {
  getRootVariables: async () => ({}),
  textStyles: async () => [],
} as unknown as ArtboardCommands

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
  for (const popover of document.querySelectorAll('.c4a-popover')) popover.remove()
})

const items = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent ?? '')
const click = (element: Element | undefined | null) =>
  act(() => {
    ;(element as HTMLElement).click()
  })
const itemNamed = (text: string) =>
  [...document.querySelectorAll('[role="menuitem"]')].find((item) => item.textContent === text)

describe('SelectionBubble ⋯ menu', () => {
  test("shows a host's submenu in place, with Back, and closes after acting", () => {
    const exported = vi.fn()
    act(() =>
      root.render(
        <SelectionBubble
          actions={
            <button className="c4a-bubble-button" type="button">
              Chat
            </button>
          }
          commands={commands}
          copy={copy}
          editable={false}
          menuItems={[
            {
              label: 'Export',
              submenu: (close) => (
                <button
                  onClick={() => {
                    exported()
                    close()
                  }}
                  role="menuitem"
                  type="button"
                >
                  PNG
                </button>
              ),
            },
          ]}
          node={node}
          revision=""
          scope="base"
        />,
      ),
    )
    // Export is no longer a button next to Chat.
    const buttons = [...container.querySelectorAll('button')].map((button) => button.textContent)
    expect(buttons).toContain('Chat')
    expect(buttons).not.toContain('Export')

    click(container.querySelector(`[aria-label="${copy.bubble.more}"]`))
    expect(items()).toContain('Export…')
    click(itemNamed('Export…'))
    expect(items()).toEqual(['Export', 'PNG'])
    // Back to the menu.
    click(itemNamed('Export'))
    expect(items()).toContain('Export…')

    click(itemNamed('Export…'))
    click(itemNamed('PNG'))
    expect(exported).toHaveBeenCalledOnce()
    expect(items()).toEqual([])
  })
})
