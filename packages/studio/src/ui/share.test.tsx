import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { StudioApi, StudioShare } from '../api.js'
import { firstChoice, SharePanel } from './share.js'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const artboards = [
  { id: 'a', name: 'A', group: 'Hero' },
  { id: 'b', name: 'B', group: 'Hero' },
  { id: 'c', name: 'C' },
]
const link = { url: 'https://review.example/r/1', updatedAt: 0, artboards: ['a', 'c'], changed: [] }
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
})

const calls: string[] = []
const api = {
  share: vi.fn(async (_file: string, ids: readonly string[]) => {
    calls.push(`share ${ids}`)
    return {}
  }),
  stopSharing: vi.fn(async () => {}),
} as unknown as StudioApi

function show(share: StudioShare, listed = artboards) {
  calls.length = 0
  act(() =>
    root.render(
      <SharePanel
        active="a"
        api={api}
        artboards={listed}
        file="f"
        onStatus={() => {}}
        refresh={() => {}}
        settle={async () => void calls.push('settle')}
        share={share}
      />,
    ),
  )
}
const click = (text: string) =>
  act(async () => {
    const button = [...container.querySelectorAll('button')].find((item) =>
      item.textContent?.startsWith(text),
    )
    if (!button) throw new Error(`No button "${text}" in: ${container.textContent}`)
    button.click()
  })

test('the proposals of the artboard in use are chosen first', () => {
  expect(firstChoice(artboards, 'a')).toEqual(['a', 'b'])
  expect(firstChoice(artboards, 'c')).toEqual(['a', 'b', 'c'])
})

test('a new link waits for the edits still being saved', async () => {
  show({ account: 'João' })
  await click('Create link to 2 artboards')
  expect(calls).toEqual(['settle', 'share a,b'])
})

test('an update sends what the link shows, without the artboards that are gone', async () => {
  show({ account: 'João', link: { ...link, changed: ['a', 'c'] } }, artboards.slice(0, 2))
  await click('Update link')
  expect(calls).toEqual(['settle', 'share a'])
})

test('stopping asks first', async () => {
  show({ account: 'João', link })
  await click('Stop sharing')
  expect(api.stopSharing).not.toHaveBeenCalled()
  await click('Stop sharing')
  expect(api.stopSharing).toHaveBeenCalledWith('f')
})

test('without an account the link asks for a sign-in and says why', () => {
  show({ link, error: 'Sign in again to update the link and its comments.' })
  expect(container.textContent).toContain('Sign in again')
  expect(container.textContent).not.toContain('Create link')
})

test('copying says so on the button, and a copy that fails says why', async () => {
  const writeText = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  show({ account: 'João', link })
  await click('Copy link')
  expect(writeText).toHaveBeenCalledWith(link.url)
  expect(container.querySelector('.c4a-studio-share-copy')?.textContent).toBe('Copied')
  writeText.mockRejectedValueOnce(new Error('denied'))
  await click('Copied')
  expect(container.querySelector('[role="alert"]')?.textContent).toMatch(/Could not copy/)
  vi.unstubAllGlobals()
})
