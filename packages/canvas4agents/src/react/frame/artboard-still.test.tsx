import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { EVENT_KEY } from '../../protocol.js'
import { ArtboardFrame, type ArtboardFrameProps } from './artboard-frame.js'

// The swap between an image and the live page: a frame of white, or an old image left over a page
// being edited, are both seen by the person and by no other test.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const show = (props: Partial<ArtboardFrameProps>) =>
  act(() =>
    root.render(
      <ArtboardFrame
        backdrop="rgb(1, 2, 3)"
        frameHtml="<p>Page</p>"
        frameKey={0}
        height={900}
        id="home"
        name="Home"
        onEvent={() => undefined}
        register={() => undefined}
        viewport="desktop"
        width={1280}
        {...props}
      />,
    ),
  )
const say = (type: string, more: object = {}) =>
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { [EVENT_KEY]: type, ...more },
        origin: 'null',
        source: container.querySelector('iframe')?.contentWindow ?? null,
      }),
    )
  })
const still = () => container.querySelector<HTMLElement>('.c4a-still')
const page = () => container.querySelector<HTMLElement>('.c4a-artboard-page')

test('the still covers the page until it was painted, also when the page reloads', () => {
  const image = { url: 'blob:x', pageHeight: 900 }
  show({ live: false, still: image })
  show({ live: true, still: image })
  say('ready', { height: 900 })
  expect(still()?.dataset.behind).toBeUndefined()
  say('painted', { opaque: true })
  // Behind a page that hides it, for the frame an iframe back on screen has no pixels.
  expect(still()?.dataset.behind).toBe('')
  show({ live: true, still: image, frameKey: 1 })
  expect(still()?.dataset.behind).toBeUndefined()
  // A page without a background of its own would show it through.
  say('painted', { opaque: false })
  expect(still()).toBeNull()
})

test('with no image yet, the page shows its background color', () => {
  show({ live: false })
  expect(page()?.style.backgroundColor).toBe('rgb(1, 2, 3)')
  show({ live: true })
  expect(container.querySelector('iframe')?.style.backgroundColor).toBe('rgb(1, 2, 3)')
  say('painted', { opaque: false })
  expect(container.querySelector('iframe')?.style.backgroundColor).toBe('')
})
