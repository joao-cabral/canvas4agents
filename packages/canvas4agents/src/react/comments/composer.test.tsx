import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createCanvasCopy } from '../i18n/index.js'
import {
  CommentComposer,
  mentionQuery,
  mentionValue,
  PromptComposer,
  readMentionValue,
} from './comments.js'

// The @mention is a token at the start of the composer's text: typing it (or "@" and picking it)
// checks "Send to", Backspace right after it removes it whole and unchecks the box, and the text
// the person writes never sits under it.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const copy = createCanvasCopy('en').comments
const token = copy.mention
const pattern = new RegExp(`(^|\\s)${token}\\b\\s?`, 'i')

describe('mention value', () => {
  test('the field holds the token, a space and the body', () => {
    expect(mentionValue(token, true, 'hello')).toEqual({
      value: `${token} hello`,
      prefix: token.length + 1,
    })
    expect(mentionValue(token, false, 'hello')).toEqual({ value: 'hello', prefix: 0 })
  })

  test('typing the name makes the token; cutting the token turns it off', () => {
    expect(readMentionValue(`${token} make it red`, token, false, pattern, true)).toEqual({
      on: true,
      body: 'make it red',
    })
    expect(readMentionValue(`make it ${token} red`, token, false, pattern, true)).toEqual({
      on: true,
      body: 'make it red',
    })
    // Not allowed (no assistant): stays text.
    expect(readMentionValue(`${token} hi`, token, false, pattern, false).on).toBe(false)
    expect(readMentionValue(`${token} more`, token, true, pattern, true)).toEqual({
      on: true,
      body: 'more',
    })
    expect(readMentionValue(`${token.slice(0, -1)} more`, token, true, pattern, true).on).toBe(
      false,
    )
  })

  test('"@" and the start of the name offer the mention', () => {
    expect(mentionQuery('@', 1, 'Agent')).toBe('@')
    expect(mentionQuery('fix @ag', 7, 'Agent')).toBe('@ag')
    expect(mentionQuery('fix @x', 6, 'Agent')).toBeUndefined()
    expect(mentionQuery('mail@ag', 7, 'Agent')).toBeUndefined()
  })
})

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

const field = () => container.querySelector('textarea') as HTMLTextAreaElement
const box = () => container.querySelector('input[type="checkbox"]') as HTMLInputElement
const type = (value: string, caret = value.length) => {
  const element = field()
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  act(() => {
    setter?.call(element, value)
    element.setSelectionRange(caret, caret)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const key = (name: string) =>
  act(() => {
    field().dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    )
  })

function renderComposer(onSubmit = vi.fn()) {
  act(() =>
    root.render(
      <CommentComposer
        artboardName="Home"
        at={{ left: 0, top: 0 }}
        busy={false}
        canSendToAssistant
        copy={copy}
        label="h1"
        onCancel={() => {}}
        onSubmit={onSubmit}
      />,
    ),
  )
  return onSubmit
}

describe('CommentComposer mention token', () => {
  test('typing the mention checks the box and shows the token, Backspace removes both', () => {
    renderComposer()
    expect(box().checked).toBe(false)
    type(`${token} `)
    expect(box().checked).toBe(true)
    expect(field().value).toBe(`${token} `)
    expect(container.querySelector('.c4a-mention-token')?.textContent).toBe(token)

    type(`${token} bigger`)
    // Backspace right after the token (the caret at the start of the body).
    field().setSelectionRange(token.length + 1, token.length + 1)
    key('Backspace')
    expect(box().checked).toBe(false)
    expect(field().value).toBe('bigger')
    expect(container.querySelector('.c4a-mention-token')).toBeNull()
  })

  test('"@" offers the assistant, and picking it makes the token', () => {
    renderComposer()
    type('@')
    const option = container.querySelector('.c4a-mention-option') as HTMLButtonElement
    expect(option).not.toBeNull()
    act(() => {
      option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    })
    expect(box().checked).toBe(true)
    expect(field().value).toBe(`${token} `)
  })

  test('the checkbox adds and removes the token; the comment is sent without it', () => {
    const onSubmit = renderComposer()
    type('bigger')
    act(() => box().click())
    expect(field().value).toBe(`${token} bigger`)
    key('Enter')
    expect(onSubmit).toHaveBeenCalledWith({ body: 'bigger', sendToAssistant: true })
  })
})

describe('PromptComposer', () => {
  test('names the element, never sends an empty text, sends on Enter and gives up on Escape', () => {
    const onSubmit = vi.fn()
    const onCancel = vi.fn()
    act(() =>
      root.render(
        <PromptComposer
          artboardName="Home"
          at={{ left: 0, top: 0 }}
          copy={copy}
          label="Heading"
          onCancel={onCancel}
          onSubmit={onSubmit}
          placeholder="Ask the agent about this…"
          text="Welcome"
        />,
      ),
    )
    expect(container.textContent).toContain('Home › Heading “Welcome”')
    expect(field().placeholder).toBe('Ask the agent about this…')
    expect(box()).toBeNull()
    const send = container.querySelector('.c4a-send') as HTMLButtonElement
    expect(send.disabled).toBe(true)
    type('  ')
    key('Enter')
    expect(onSubmit).not.toHaveBeenCalled()
    type('Make it bolder')
    act(() => {
      field().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }),
      )
    })
    expect(onSubmit).not.toHaveBeenCalled()
    key('Enter')
    expect(onSubmit).toHaveBeenCalledWith('Make it bolder')
    key('Escape')
    expect(onCancel).toHaveBeenCalledOnce()
  })
})
