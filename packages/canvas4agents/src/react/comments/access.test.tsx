import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { createCanvasCopy } from '../i18n/index.js'
import type { CanvasComment } from '../types.js'
import { CommentsPanel, CommentThread } from './comments.js'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const copy = createCanvasCopy('en').comments
const comment: CanvasComment = {
  id: 'c1',
  artboardId: 'home',
  path: '0',
  target: { tag: 'h1', label: 'Heading', text: 'Hi' },
  body: 'Show the date first',
  authorName: 'Ana Lima',
  createdAt: '2026-12-22T12:00:00.000Z',
  resolvedAt: null,
}
const nothing = () => {}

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

function show(shown: CanvasComment) {
  act(() =>
    root.render(
      <>
        <CommentThread
          at={{ left: 0, top: 0 }}
          busy={false}
          canSendToAssistant={false}
          canWrite
          comment={shown}
          copy={copy}
          onClose={nothing}
          onDelete={nothing}
          onEdit={nothing}
          onReply={nothing}
          onResolve={nothing}
        />
        <CommentsPanel
          comments={[shown]}
          copy={copy}
          onClose={nothing}
          onDelete={nothing}
          onOpen={nothing}
          onResolve={nothing}
        />
      </>,
    ),
  )
}
const count = (label: string) => document.querySelectorAll(`[aria-label="${label}"]`).length
const menuItems = () => {
  act(() => document.querySelector<HTMLElement>(`[aria-label="${copy.more}"]`)?.click())
  return [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)
}

test('without access every action is there', () => {
  show(comment)
  expect([count(copy.resolve), count(copy.delete)]).toEqual([2, 1])
  expect(menuItems()).toEqual([copy.edit, copy.delete])
})

test('access hides what the person cannot do, and replying stays', () => {
  show({ ...comment, access: { edit: false, resolve: false, remove: false } })
  expect([count(copy.resolve), count(copy.delete), count(copy.more)]).toEqual([0, 0, 0])
  expect(count(copy.reply)).toBe(1)
})

test('the owner of a link resolves and deletes, but does not edit, what others wrote', () => {
  show({ ...comment, access: { edit: false } })
  expect(count(copy.resolve)).toBe(2)
  expect(menuItems()).toEqual([copy.delete])
})

test('the photo of the author, and the initials when it does not load', () => {
  show({ ...comment, authorAvatarUrl: 'https://a.example/ana.png' })
  const images = [...container.querySelectorAll('img')]
  expect(images.map((image) => image.getAttribute('src'))).toEqual([
    'https://a.example/ana.png',
    'https://a.example/ana.png',
  ])
  act(() => {
    for (const image of images) image.dispatchEvent(new Event('error'))
  })
  expect(container.querySelectorAll('img')).toHaveLength(0)
  expect(container.querySelector('.c4a-avatar')?.textContent).toBe('AL')
})
