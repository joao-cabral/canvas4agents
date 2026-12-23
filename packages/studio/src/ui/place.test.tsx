import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { StudioApi, StudioPlace } from '../api.js'
import { Switcher } from './switcher.js'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A person finds where their canvas is in the files' menu, and it moves only after they confirm.

let container: HTMLDivElement
let root: Root
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const moveCanvas = vi.fn(async (_project: string, to: string) => {
  calls.push(`move ${to}`)
  return { kind: to, folder: '' } as StudioPlace
})

const show = (place: StudioPlace) =>
  act(() =>
    root.render(
      <Switcher
        currentId="main"
        items={[{ id: 'main', label: 'Main', name: 'Main' }]}
        noun="file"
        onChoose={() => {}}
        place={{
          api: { moveCanvas } as unknown as StudioApi,
          project: 'p',
          place,
          settle: async () => void calls.push('settle'),
          refresh: () => calls.push('refresh'),
          onStatus: (status) => calls.push(String(status)),
        }}
      />,
    ),
  )
const click = (text: string) =>
  act(async () => {
    const button = [...document.querySelectorAll('button')].find((item) =>
      item.textContent?.startsWith(text),
    )
    if (!button) throw new Error(`No button "${text}" in: ${document.body.textContent}`)
    button.click()
  })
const dialog = () => document.querySelector('[role="dialog"]')?.textContent

test('says where the canvas is, and moves it once confirmed, with the edits being saved', async () => {
  show({ kind: 'computer', folder: '/me/projects/site', other: '/site/.c', worktrees: 'all' })
  await click('Main')
  await click('Saved on this computer')
  expect(dialog()).toContain('/me/projects/site')
  await click('Save in the project')
  expect(calls).toEqual([])
  expect(dialog()).toContain('/site/.c')
  expect(dialog()).toContain('main folder')
  await click('Save in the project')
  expect(calls).toEqual([
    'settle',
    'move project',
    'refresh',
    'The canvas is now saved in the project',
  ])
  expect(dialog()).toBeUndefined()
})

test('shows why it did not move, and offers nothing where it cannot', async () => {
  show({ kind: 'project', folder: '/site/.c', other: '/me' })
  await click('Main')
  await click('Saved in the project')
  await click('Keep on this computer')
  moveCanvas.mockRejectedValueOnce(new Error('There is another canvas in /me.'))
  await click('Keep on this computer')
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('another canvas in /me')
  await click('Cancel')
  show({ kind: 'project', folder: '/site/designs' })
  await click('Main')
  await click('Saved in the project')
  expect(dialog()).toContain('/site/designs')
  expect(dialog()).not.toContain('Keep on this computer')
})
