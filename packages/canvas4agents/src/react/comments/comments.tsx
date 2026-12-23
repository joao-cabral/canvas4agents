import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { canvasViewportOf } from '../frame/keep-inside.js'
import { formatCommentDate, useCanvasHost } from '../host.js'
import type { CanvasCopy } from '../i18n/index.js'
import {
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  CommentIcon,
  EyeIcon,
  MoreIcon,
  SparkIcon,
  TrashIcon,
  UndoIcon,
} from '../icons.js'
import { MenuItem, OVERLAY_ATTRIBUTE, Popover, usePopover } from '../popover.js'
import type { CanvasComment, CanvasCommentReply, CanvasCommentsAdapter } from '../types.js'
import {
  PROMPT_GAP,
  type PromptBox,
  type PromptPlace,
  promptPlacement,
} from './prompt-placement.js'

/**
 * Comments on elements: a comment mode in the toolbar, pins with the author's avatar (double when
 * the assistant replied), a composer with "Send to …", a thread with replies and the "All
 * comments" panel. State and placement live in the editor and the canvas; this is presentation.
 */

type CommentsCopy = CanvasCopy['comments']

/** Longest comment or reply (characters). */
export const MAX_COMMENT_LENGTH = 2000
/** The same text sent again within this window is a repeated send, not a new message. */
const RESEND_WINDOW_MS = 5000

const overlay = { [OVERLAY_ATTRIBUTE]: '' }

export type CommentsFilter = 'all' | 'open' | 'resolved'

/** The assistant replied in the thread: the pin becomes double. */
export function assistantReplied(comment: Pick<CanvasComment, 'replies'>) {
  return Boolean(comment.replies?.some((reply) => reply.author === 'assistant'))
}

/** Sent to the assistant and the last word is still the person's: it is working on it. */
export function awaitingAssistant(comment: Pick<CanvasComment, 'replies' | 'sentToAssistant'>) {
  const last = comment.replies?.at(-1)
  return last
    ? last.author === 'user' && Boolean(last.sentToAssistant)
    : Boolean(comment.sentToAssistant)
}

/** Initials of a name (first and last word); no name = "?". */
export function initialsOf(name: string | null | undefined) {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  const first = words[0]?.[0] ?? ''
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : ''
  return (first + last).toUpperCase() || '?'
}

function useCommentDate() {
  const host = useCanvasHost()
  return (iso: string) => formatCommentDate(host, iso)
}

function Avatar({
  name,
  url,
  small,
}: {
  name: string | null | undefined
  url?: string | null | undefined
  small?: boolean
}) {
  const [failed, setFailed] = useState<string>()
  return (
    <span aria-hidden className={`c4a-avatar${small ? ' c4a-avatar-sm' : ''}`}>
      {url && url !== failed ? (
        <img alt="" onError={() => setFailed(url)} referrerPolicy="no-referrer" src={url} />
      ) : (
        initialsOf(name)
      )}
    </span>
  )
}

function AssistantAvatar({ small }: { small?: boolean }) {
  const { assistant } = useCanvasHost()
  return (
    <span aria-hidden className={`c4a-avatar c4a-avatar-assistant${small ? ' c4a-avatar-sm' : ''}`}>
      {assistant?.avatarUrl ? (
        <img alt="" src={assistant.avatarUrl} />
      ) : (
        <SparkIcon size={small ? 11 : 13} />
      )}
    </span>
  )
}

/**
 * A comment pin: the author's avatar with its tail at the bottom left (the element's corner);
 * with an assistant reply, its avatar sits next to it.
 */
export function CommentPin({
  authorName,
  authorAvatarUrl,
  withAssistant,
  active,
  pending,
  label,
  onClick,
}: {
  authorName: string | null
  authorAvatarUrl?: string | null | undefined
  withAssistant?: boolean
  active?: boolean
  pending?: boolean
  label: string
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <button
      aria-label={label}
      className="c4a-pin"
      data-active={active || undefined}
      data-pending={pending || undefined}
      onClick={(event) => {
        event.stopPropagation()
        onClick?.(event)
      }}
      // The pin sits over the iframe: its click must not reach the canvas (clearing the selection).
      onPointerDown={(event) => event.stopPropagation()}
      tabIndex={pending ? -1 : 0}
      title={label}
      type="button"
    >
      <Avatar name={authorName} url={authorAvatarUrl} />
      {withAssistant ? (
        <span className="c4a-pin-second">
          <AssistantAvatar />
        </span>
      ) : null}
    </button>
  )
}

/**
 * The comment tool in the toolbar: the bubble toggles comment mode; the caret opens "Show
 * comments" (pins) and "All comments" (the panel).
 */
export function CommentToolSlot({
  copy,
  commenting,
  showPins,
  openCount,
  panelOpen,
  onToggle,
  onTogglePins,
  onShowAll,
}: {
  copy: CommentsCopy
  commenting: boolean
  showPins: boolean
  openCount: number
  panelOpen: boolean
  onToggle: () => void
  onTogglePins: () => void
  onShowAll: () => void
}) {
  const menu = usePopover()
  return (
    <span className="c4a-tool-slot">
      <button
        aria-label={commenting ? copy.stop : copy.tool}
        aria-pressed={commenting}
        className="c4a-tool"
        onClick={onToggle}
        title={commenting ? copy.stop : copy.tool}
        type="button"
      >
        <CommentIcon />
      </button>
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        aria-label={copy.options}
        className="c4a-tool c4a-tool-caret"
        onClick={() => menu.setOpen(!menu.open)}
        ref={menu.anchor}
        title={copy.options}
        type="button"
      >
        <ChevronDownIcon size={12} />
      </button>
      <Popover
        align="center"
        anchor={menu.anchor}
        label={copy.options}
        onOpenChange={menu.setOpen}
        open={menu.open}
        role="menu"
        side="top"
      >
        <MenuItem
          checked={showPins}
          icon={<EyeIcon />}
          onSelect={() => {
            menu.setOpen(false)
            onTogglePins()
          }}
        >
          {copy.showPins}
        </MenuItem>
        <MenuItem
          checked={panelOpen}
          icon={<CommentIcon />}
          onSelect={() => {
            menu.setOpen(false)
            onShowAll()
          }}
          shortcut={openCount ? String(openCount) : undefined}
        >
          {copy.showAll}
        </MenuItem>
      </Popover>
    </span>
  )
}

/** A floating box next to the pin, inside the canvas (to the right, or the left when it does not fit). */
function useFloatingBox(at: { left: number; top: number }, width: number) {
  const root = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number }>()
  const [, remeasure] = useState(0)
  useEffect(() => {
    const viewport = canvasViewportOf(root.current)
    if (!viewport || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(() => remeasure((value) => value + 1))
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    const pane = root.current?.offsetParent
    if (!root.current || !(pane instanceof HTMLElement)) return
    const paneBox = pane.getBoundingClientRect()
    const viewport = canvasViewportOf(root.current)?.getBoundingClientRect()
    const minLeft = Math.max(0, (viewport?.left ?? paneBox.left) - paneBox.left) + 12
    const maxRight =
      Math.min(pane.clientWidth, (viewport?.right ?? paneBox.right) - paneBox.left) - 12
    const minTop = Math.max(0, (viewport?.top ?? paneBox.top) - paneBox.top) + 12
    const maxBottom =
      Math.min(pane.clientHeight, (viewport?.bottom ?? paneBox.bottom) - paneBox.top) - 12
    const height = root.current.offsetHeight
    const right = at.left + 10
    const left =
      right + width <= maxRight
        ? right
        : Math.max(minLeft, Math.min(at.left - width - 52, maxRight - width))
    const top = Math.max(minTop, Math.min(at.top - 30, maxBottom - height))
    setPosition((current) =>
      current?.left === left && current.top === top ? current : { left, top },
    )
  })
  return { root, style: position ?? { left: at.left + 10, top: at.top - 30 } }
}

/** `@name` typed at the start, middle or end of the text. */
function mentionPattern(name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')
  return new RegExp(`(^|\\s)@${escaped}\\b\\s?`, 'i')
}

/**
 * Keys typed on the artboard right after the click that opened the composer (`typed` from the
 * bridge): `tick` changes on every key and `take` hands over (and empties) what arrived.
 */
export type ComposerTyped = { tick: number; take: () => string }

/**
 * The text of a field that starts with the mention: `token` then a space. `prefix` is how many
 * characters of the value the token takes (the space included).
 */
export function mentionValue(token: string, on: boolean, body: string) {
  const prefix = on ? token.length + 1 : 0
  return { value: on ? `${token} ${body}` : body, prefix }
}

/**
 * A change of the field's text, with the mention as a token at its start: what the body and the
 * "Send to" box become. A token cut short turns the box off (its rest stays as text); `@name`
 * typed anywhere becomes the token.
 */
export function readMentionValue(
  value: string,
  token: string,
  on: boolean,
  pattern: RegExp,
  allowed: boolean,
): { on: boolean; body: string } {
  if (on) {
    if (value.startsWith(`${token} `)) return { on: true, body: value.slice(token.length + 1) }
    if (value.startsWith(token)) return { on: true, body: value.slice(token.length).trimStart() }
    return { on: false, body: value }
  }
  if (allowed && pattern.test(value)) {
    return { on: true, body: value.replace(pattern, '$1').replace(/^\s+/, '') }
  }
  return { on: false, body: value }
}

/** The `@…` being typed before the caret when it could become the mention (`@`, `@ag`…). */
export function mentionQuery(text: string, caret: number, name: string): string | undefined {
  const match = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret))
  if (!match) return undefined
  const typed = (match[2] ?? '').toLowerCase()
  const plain = name.replace(/\s+/g, '').toLowerCase()
  return plain.startsWith(typed) && typed.length < plain.length ? `@${match[2] ?? ''}` : undefined
}

/**
 * Text field with "Send to …": the mention (`@name`) is a token at the start of the text, drawn
 * as a pill behind the field's own letters (a mirror under a transparent textarea), so it never
 * covers the text. Typing `@name`, or `@` and picking the name, makes it and checks the box;
 * Backspace right after it removes it whole. Enter sends, Shift+Enter breaks a line, Escape gives
 * up.
 */
function MessageField({
  copy,
  placeholder,
  assistantPlaceholder,
  autoFocus,
  busy,
  initialToAssistant = false,
  canSendToAssistant,
  showCheckbox,
  onCancel,
  onSubmit,
  typed,
}: {
  copy: CommentsCopy
  placeholder: string
  assistantPlaceholder?: string
  autoFocus?: boolean
  busy: boolean
  initialToAssistant?: boolean
  canSendToAssistant: boolean
  showCheckbox: boolean
  onCancel: () => void
  onSubmit: (input: { body: string; sendToAssistant: boolean }) => boolean | undefined
  typed?: ComposerTyped
}) {
  const [body, setBody] = useState('')
  useEffect(() => {
    if (!typed?.tick) return
    const text = typed.take()
    if (text) setBody((current) => (current + text).slice(0, MAX_COMMENT_LENGTH))
  }, [typed])
  const [toAssistant, setToAssistant] = useState(initialToAssistant && canSendToAssistant)
  const input = useRef<HTMLTextAreaElement>(null)
  const token = copy.mention
  const mention = useMemo(() => mentionPattern(copy.assistantName), [copy.assistantName])
  const { value, prefix } = mentionValue(token, toAssistant, body)
  // Where the caret goes after React writes the value (a token added or removed).
  const caretAfter = useRef<number | null>(null)
  // The box scrolls (not the textarea, as tall as its text): keep the end in view while writing it.
  const scroller = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    void value
    const element = input.current
    if (!element) return
    if (caretAfter.current !== null) {
      element.setSelectionRange(caretAfter.current, caretAfter.current)
      caretAfter.current = null
    }
    const box = scroller.current
    if (box && element.selectionEnd === element.value.length) box.scrollTop = box.scrollHeight
  }, [value])
  const [query, setQuery] = useState<string>()
  const readQuery = () => {
    const element = input.current
    if (!element || toAssistant || !canSendToAssistant) return setQuery(undefined)
    setQuery(mentionQuery(element.value, element.selectionStart ?? 0, copy.assistantName))
  }
  const setMention = (on: boolean, nextBody: string, caret: number) => {
    caretAfter.current = caret
    setToAssistant(on)
    setBody(nextBody)
  }
  /** Turns the `@…` before the caret into the token. */
  const pickMention = () => {
    const element = input.current
    if (!element || !query) return
    const caret = element.selectionStart ?? 0
    const before = element.value.slice(0, caret - query.length).replace(/\s+$/, '')
    const rest = `${before}${before && element.value.slice(caret) ? ' ' : ''}${element.value.slice(caret)}`
    setQuery(undefined)
    setMention(true, rest.replace(/^\s+/, ''), token.length + 1 + before.length)
    element.focus()
  }
  const toggle = (on: boolean) => {
    setMention(on, body, on ? value.length - prefix + token.length + 1 : body.length)
    input.current?.focus()
  }

  const canSubmit = body.trim().length > 0 && !busy
  const lastSent = useRef<{ body: string; at: number } | null>(null)
  const submit = () => {
    if (!canSubmit) return
    const text = body.trim()
    const last = lastSent.current
    if (last && last.body === text && Date.now() - last.at < RESEND_WINDOW_MS) return
    lastSent.current = { body: text, at: Date.now() }
    if (onSubmit({ body: text, sendToAssistant: toAssistant }) !== false) {
      setBody('')
      setToAssistant(initialToAssistant && canSendToAssistant)
    }
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // The canvas and the bridge have key shortcuts (Delete, Escape, ⌘Z): the field keeps its keys.
    event.stopPropagation()
    const { selectionStart: start, selectionEnd: end } = event.currentTarget
    if (query && (event.key === 'Tab' || event.key === 'Enter') && !event.shiftKey) {
      event.preventDefault()
      pickMention()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (query) setQuery(undefined)
      else onCancel()
    } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    } else if (
      toAssistant &&
      (event.key === 'Backspace' || event.key === 'Delete') &&
      start === end &&
      (event.key === 'Backspace' ? start > 0 && start <= prefix : start < prefix)
    ) {
      // The token goes whole, and the box with it.
      event.preventDefault()
      setMention(false, body, 0)
    }
  }
  return (
    <>
      <div className="c4a-message">
        <div className="c4a-message-input" data-mention={toAssistant || undefined} ref={scroller}>
          <div className="c4a-message-layers">
            <div className="c4a-message-mirror" aria-hidden="true">
              {toAssistant ? <span className="c4a-mention-token">{token}</span> : null}
              {toAssistant ? ' ' : ''}
              {toAssistant && !body && assistantPlaceholder ? (
                <span className="c4a-message-hint">{assistantPlaceholder}</span>
              ) : (
                body
              )}
              {/* A last empty line still takes its height. */}
              {'\u200b'}
            </div>
            <textarea
              aria-label={toAssistant ? `${placeholder} (${token})` : placeholder}
              // biome-ignore lint/a11y/noAutofocus: the box opens from a click on the element or the pin; writing is the next step.
              autoFocus={autoFocus}
              maxLength={MAX_COMMENT_LENGTH + prefix}
              onChange={(event) => {
                const element = event.target
                const next = readMentionValue(
                  element.value,
                  token,
                  toAssistant,
                  mention,
                  canSendToAssistant,
                )
                if (next.on !== toAssistant) {
                  caretAfter.current = next.on
                    ? mentionValue(token, true, next.body).value.length
                    : element.selectionStart
                }
                setToAssistant(next.on)
                setBody(next.body)
                readQuery()
              }}
              onKeyDown={onKeyDown}
              onKeyUp={readQuery}
              onSelect={(event) => {
                // The caret never stops inside the token.
                const element = event.currentTarget
                if (
                  toAssistant &&
                  element.selectionStart === element.selectionEnd &&
                  element.selectionStart < prefix
                ) {
                  element.setSelectionRange(prefix, prefix)
                }
              }}
              onBlur={() => setQuery(undefined)}
              placeholder={toAssistant ? undefined : placeholder}
              ref={input}
              rows={1}
              spellCheck={!toAssistant || body.length > 0}
              value={value}
            />
          </div>
        </div>
        <button
          aria-label={copy.send}
          className="c4a-send"
          disabled={!canSubmit}
          onClick={submit}
          title={copy.send}
          type="button"
        >
          <ArrowUpIcon />
        </button>
      </div>
      {query ? (
        <div className="c4a-mention-suggest" role="listbox" aria-label={copy.sendToAssistant}>
          <button
            aria-selected="true"
            className="c4a-mention-option"
            onMouseDown={(event) => {
              event.preventDefault()
              pickMention()
            }}
            role="option"
            type="button"
          >
            <span className="c4a-mention">{token}</span>
            <span className="c4a-mention-option-hint">{copy.sendToAssistant}</span>
          </button>
        </div>
      ) : null}
      {showCheckbox && canSendToAssistant ? (
        <label className="c4a-message-option">
          <input
            checked={toAssistant}
            onChange={(event) => {
              toggle(event.target.checked)
            }}
            type="checkbox"
          />
          {copy.sendToAssistant}
        </label>
      ) : null}
    </>
  )
}

/** "Artboard › Button "Buy"": artboard, layer and the start of the text. */
function Breadcrumb({ artboard, label, text }: { artboard: string; label: string; text?: string }) {
  const quoted = text ? ` “${text.length > 40 ? `${text.slice(0, 40)}…` : text}”` : ''
  return (
    <p className="c4a-breadcrumb" title={`${artboard} › ${label}${quoted}`}>
      {artboard}
      <span> › </span>
      <strong>{label}</strong>
      {quoted}
    </p>
  )
}

/** Composer anchored to the element: stays open until sent; Escape closes and discards. */
export function CommentComposer({
  copy,
  at,
  artboardName,
  label,
  text,
  busy,
  initialToAssistant,
  canSendToAssistant,
  onCancel,
  onSubmit,
  typed,
}: {
  copy: CommentsCopy
  /** Where the element's top right corner is, in px of the canvas. */
  at: { left: number; top: number }
  artboardName: string
  label: string
  text?: string
  busy: boolean
  initialToAssistant?: boolean
  canSendToAssistant: boolean
  onCancel: () => void
  onSubmit: (input: { body: string; sendToAssistant: boolean }) => void
  typed?: ComposerTyped
}) {
  const { root, style } = useFloatingBox(at, 320)
  return (
    <div
      aria-label={copy.placeholder}
      className="c4a-comment-box c4a-composer"
      onPointerDown={(event) => event.stopPropagation()}
      ref={root}
      role="dialog"
      style={style}
      {...overlay}
    >
      <Breadcrumb artboard={artboardName} label={label} text={text} />
      <MessageField
        autoFocus
        busy={busy}
        canSendToAssistant={canSendToAssistant}
        copy={copy}
        initialToAssistant={initialToAssistant}
        onCancel={onCancel}
        onSubmit={(input) => {
          onSubmit(input)
          // The composer closes when the save comes back (the editor drops the draft).
          return false
        }}
        placeholder={copy.placeholder}
        showCheckbox
        typed={typed}
      />
    </div>
  )
}

/** The prompt's width where the canvas has room for it. */
const PROMPT_WIDTH = 380

/**
 * A field for one message to a host's chat, below what it is about (`promptPlacement`): Enter
 * sends the text (never an empty one), Shift+Enter breaks a line, Escape or × gives up.
 */
export function PromptComposer({
  copy,
  target,
  bounds,
  avoid,
  request,
  artboardName,
  label,
  text,
  placeholder,
  onCancel,
  onSubmit,
}: {
  copy: CommentsCopy
  /** What the field is about (the element, or the artboard's top), in px of the canvas. */
  target: PromptBox
  /** The part of the canvas it stays in (without the bars over it), in px of the canvas. */
  bounds: PromptBox
  /** Boxes next to the target it should not cover either (the selection bubble), measured when placed. */
  avoid?: () => readonly PromptBox[]
  /** Changes when the host asks for the field again while it is open: it takes the focus back. */
  request?: unknown
  artboardName: string
  label?: string
  text?: string
  placeholder: string
  onCancel: () => void
  onSubmit: (text: string) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<PromptPlace>()
  useLayoutEffect(() => {
    const element = root.current
    if (!element) return
    const next = promptPlacement({
      target,
      avoid: avoid?.() ?? [],
      size: { width: PROMPT_WIDTH, height: element.offsetHeight },
      bounds,
    })
    setPlace((current) =>
      current?.left === next.left && current.top === next.top && current.width === next.width
        ? current
        : next,
    )
  })
  const first = useRef(true)
  useEffect(() => {
    void request
    if (first.current) {
      first.current = false
      return
    }
    root.current?.querySelector('textarea')?.focus({ preventScroll: true })
  }, [request])
  return (
    <div
      aria-label={placeholder}
      className="c4a-comment-box c4a-composer c4a-prompt"
      data-side={place?.side}
      onKeyDown={(event) => {
        // Escape on its × (the field takes its own keys first).
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation()
          onCancel()
        }
      }}
      onPointerDown={(event) => event.stopPropagation()}
      ref={root}
      role="dialog"
      style={
        place
          ? { left: place.left, top: place.top, width: place.width }
          : // Placed before the first paint, once its height is known.
            { left: target.left, top: target.bottom + PROMPT_GAP }
      }
      {...overlay}
    >
      <div className="c4a-prompt-header">
        {label ? (
          <Breadcrumb artboard={artboardName} label={label} text={text} />
        ) : (
          <p className="c4a-breadcrumb" title={artboardName}>
            <strong>{artboardName}</strong>
          </p>
        )}
        <IconButton label={copy.close} onClick={onCancel}>
          <CloseIcon />
        </IconButton>
      </div>
      <MessageField
        autoFocus
        busy={false}
        canSendToAssistant={false}
        copy={copy}
        onCancel={onCancel}
        onSubmit={(input) => {
          onSubmit(input.body)
          return true
        }}
        placeholder={placeholder}
        showCheckbox={false}
      />
    </div>
  )
}

function ReplyItem({
  reply,
  copy,
  via,
}: {
  reply: CanvasCommentReply
  copy: CommentsCopy
  via: string | null
}) {
  const fromAssistant = reply.author === 'assistant'
  const formatDate = useCommentDate()
  return (
    <li className="c4a-reply">
      <div className="c4a-comment-meta">
        {fromAssistant ? (
          <AssistantAvatar small />
        ) : (
          <Avatar name={reply.authorName} small url={reply.authorAvatarUrl} />
        )}
        <span className="c4a-comment-author">
          <strong>
            {fromAssistant ? copy.assistantName : reply.authorName || copy.unknownAuthor}
          </strong>
          {fromAssistant && via ? (
            <span className="c4a-muted">{` · ${copy.via.replace('{{person}}', via)}`}</span>
          ) : null}
          <span className="c4a-muted">{`, ${formatDate(reply.createdAt)}`}</span>
        </span>
      </div>
      <p className="c4a-comment-text c4a-reply-text">{reply.body}</p>
    </li>
  )
}

function IconButton({
  label,
  pressed,
  onClick,
  children,
  anchor,
}: {
  label: string
  pressed?: boolean
  onClick?: () => void
  children: ReactNode
  anchor?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={pressed}
      className="c4a-icon-button"
      onClick={onClick}
      ref={anchor}
      title={label}
      type="button"
    >
      {children}
    </button>
  )
}

/** Edit and delete, behind "⋯". */
function MoreMenu({
  copy,
  onEdit,
  onDelete,
}: {
  copy: CommentsCopy
  onEdit?: (() => void) | undefined
  onDelete?: (() => void) | undefined
}) {
  const menu = usePopover()
  if (!onEdit && !onDelete) return null
  return (
    <>
      <IconButton anchor={menu.anchor} label={copy.more} onClick={() => menu.setOpen(!menu.open)}>
        <MoreIcon />
      </IconButton>
      <Popover
        align="end"
        anchor={menu.anchor}
        label={copy.more}
        onOpenChange={menu.setOpen}
        open={menu.open}
        role="menu"
      >
        {onEdit ? (
          <MenuItem
            onSelect={() => {
              menu.setOpen(false)
              onEdit()
            }}
          >
            {copy.edit}
          </MenuItem>
        ) : null}
        {onDelete ? (
          <MenuItem
            danger
            icon={<TrashIcon />}
            onSelect={() => {
              menu.setOpen(false)
              onDelete()
            }}
          >
            {copy.delete}
          </MenuItem>
        ) : null}
      </Popover>
    </>
  )
}

/**
 * A comment's thread next to its pin: author, date, resolve, ⋯ (edit, delete), close; the message,
 * the replies and the reply field (`@name` sends to the assistant).
 */
export function CommentThread({
  copy,
  comment,
  at,
  canWrite,
  canSendToAssistant,
  busy,
  onClose,
  onResolve,
  onDelete,
  onEdit,
  onReply,
  openRequest,
  settled,
}: {
  copy: CommentsCopy
  comment: CanvasComment
  at: { left: number; top: number }
  canWrite: boolean
  canSendToAssistant: boolean
  busy: boolean
  onClose: () => void
  onResolve: (resolved: boolean) => void
  onDelete: () => void
  onEdit: (body: string) => void
  onReply: (input: { body: string; sendToAssistant: boolean }) => void
  /** Changes on every opening: the thread expands again and scrolls to the end. */
  openRequest?: unknown
  /**
   * The assistant is done with it although it did not reply (its turn ended): no "working on
   * it" line.
   */
  settled?: boolean
}) {
  const { root, style } = useFloatingBox(at, 320)
  const [editing, setEditing] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const messages = useRef<HTMLDivElement>(null)
  const replyCount = comment.replies?.length ?? 0
  useLayoutEffect(() => {
    void replyCount
    void comment.id
    void collapsed
    const element = messages.current
    if (element) element.scrollTop = element.scrollHeight
  }, [replyCount, comment.id, collapsed])
  useEffect(() => {
    void openRequest
    setCollapsed(false)
  }, [openRequest])
  const waiting = !settled && awaitingAssistant(comment)
  const formatDate = useCommentDate()
  const repliesText = replyCount
    ? replyCount === 1
      ? copy.replyOne
      : copy.replies.replace('{{count}}', String(replyCount))
    : ''
  return (
    <div
      aria-label={copy.thread}
      className="c4a-comment-box c4a-thread"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.stopPropagation()
          onClose()
        }
      }}
      onPointerDown={(event) => event.stopPropagation()}
      ref={root}
      role="dialog"
      style={style}
      {...overlay}
    >
      <div className="c4a-thread-header">
        <Avatar name={comment.authorName} url={comment.authorAvatarUrl} />
        <span className="c4a-comment-author">
          <strong>{comment.authorName || copy.unknownAuthor}</strong>
          <span className="c4a-muted">{` · ${formatDate(comment.createdAt)}`}</span>
        </span>
        {canWrite ? (
          <>
            {comment.access?.resolve === false ? null : (
              <IconButton
                label={comment.resolvedAt ? copy.reopen : copy.resolve}
                onClick={() => onResolve(!comment.resolvedAt)}
                pressed={Boolean(comment.resolvedAt)}
              >
                {comment.resolvedAt ? <UndoIcon /> : <CheckIcon />}
              </IconButton>
            )}
            <MoreMenu
              copy={copy}
              onDelete={comment.access?.remove === false ? undefined : onDelete}
              onEdit={comment.access?.edit === false ? undefined : () => setEditing(comment.body)}
            />
          </>
        ) : null}
        <IconButton
          label={collapsed ? copy.expandThread : copy.collapseThread}
          onClick={() => setCollapsed((current) => !current)}
          pressed={collapsed}
        >
          {collapsed ? <ChevronRightIcon /> : <ChevronDownIcon />}
        </IconButton>
        <IconButton label={copy.close} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
      {collapsed ? (
        <button
          className="c4a-thread-collapsed"
          onClick={() => setCollapsed(false)}
          title={comment.body}
          type="button"
        >
          {comment.body}
          {repliesText ? <span className="c4a-muted">{` · ${repliesText}`}</span> : null}
        </button>
      ) : (
        <div className="c4a-thread-messages" ref={messages}>
          {editing !== null ? (
            <div className="c4a-thread-edit">
              <textarea
                aria-label={copy.edit}
                // biome-ignore lint/a11y/noAutofocus: the field opens from the menu's "Edit".
                autoFocus
                maxLength={MAX_COMMENT_LENGTH}
                onChange={(event) => setEditing(event.target.value)}
                onKeyDown={(event) => {
                  event.stopPropagation()
                  if (event.key === 'Escape') setEditing(null)
                  if (event.key === 'Enter' && !event.shiftKey && editing.trim()) {
                    event.preventDefault()
                    onEdit(editing.trim())
                    setEditing(null)
                  }
                }}
                value={editing}
              />
              <div className="c4a-row-end">
                <button className="c4a-button" onClick={() => setEditing(null)} type="button">
                  {copy.cancel}
                </button>
                <button
                  className="c4a-button c4a-button-primary"
                  disabled={!editing.trim()}
                  onClick={() => {
                    onEdit(editing.trim())
                    setEditing(null)
                  }}
                  type="button"
                >
                  {copy.save}
                </button>
              </div>
            </div>
          ) : (
            <p
              className="c4a-comment-text"
              data-resolved={Boolean(comment.resolvedAt) || undefined}
            >
              {comment.sentToAssistant ? <span className="c4a-mention">{copy.mention}</span> : null}
              {comment.body}
            </p>
          )}
          {comment.replies?.length ? (
            <ul className="c4a-replies">
              {comment.replies.map((reply) => (
                <ReplyItem copy={copy} key={reply.id} reply={reply} via={comment.authorName} />
              ))}
            </ul>
          ) : null}
          {waiting ? (
            <p className="c4a-waiting">
              <AssistantAvatar small />
              <span>{copy.assistantWorking}</span>
            </p>
          ) : null}
        </div>
      )}
      {canWrite && !collapsed ? (
        <div className="c4a-thread-reply">
          <MessageField
            assistantPlaceholder={copy.replyToAssistant}
            busy={busy}
            canSendToAssistant={canSendToAssistant}
            copy={copy}
            onCancel={onClose}
            onSubmit={(input) => {
              onReply(input)
              return true
            }}
            placeholder={copy.reply}
            showCheckbox={false}
          />
        </div>
      ) : null}
    </div>
  )
}

/**
 * "All comments", next to the canvas: author, date, the assistant mark when it was involved, the
 * text, "N replies", resolve and delete on hover, and the all/open/resolved filter. Clicking an item
 * goes to the element and opens the thread.
 */
export function CommentsPanel({
  copy,
  comments,
  canWrite = true,
  onClose,
  onOpen,
  onResolve,
  onDelete,
}: {
  copy: CommentsCopy
  comments: readonly CanvasComment[]
  canWrite?: boolean
  onClose: () => void
  onOpen: (commentId: string) => void
  onResolve: (commentId: string, resolved: boolean) => void
  onDelete: (commentId: string) => void
}) {
  const formatDate = useCommentDate()
  const [filter, setFilter] = useState<CommentsFilter>('all')
  const resolved = comments.filter((comment) => comment.resolvedAt)
  const open = comments.filter((comment) => !comment.resolvedAt)
  const filters = [
    { id: 'all', label: copy.filterAll, list: comments, empty: copy.emptyAll },
    { id: 'open', label: copy.filterOpen, list: open, empty: copy.emptyOpen },
    { id: 'resolved', label: copy.filterResolved, list: resolved, empty: copy.emptyResolved },
  ] as const
  const shown = filters.find((item) => item.id === filter) ?? filters[0]
  const visible = shown.list
  return (
    <aside aria-label={copy.showAll} className="c4a-root c4a-side-panel" {...overlay}>
      <div className="c4a-panel-header">
        <h2>{copy.showAll}</h2>
        <IconButton label={copy.close} onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </div>
      <div className="c4a-comments-filter">
        {/* biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form. */}
        <div aria-label={copy.filter} className="c4a-segmented" role="group">
          {filters.map(({ id, label, list }) => (
            <button
              aria-pressed={filter === id}
              key={id}
              onClick={() => setFilter(id)}
              type="button"
            >
              {label}
              <span className="c4a-segment-count">{list.length}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="c4a-panel-body">
        {visible.length === 0 ? (
          <div className="c4a-empty">
            <p>{shown.empty}</p>
            {filter === 'resolved' ? null : <p className="c4a-muted">{copy.emptyHint}</p>}
          </div>
        ) : (
          <ul className="c4a-comment-list">
            {visible.map((comment) => {
              const replies = comment.replies?.length ?? 0
              return (
                <li key={comment.id}>
                  <button
                    className="c4a-comment-item"
                    onClick={() => onOpen(comment.id)}
                    type="button"
                  >
                    <span className="c4a-comment-meta">
                      <Avatar name={comment.authorName} url={comment.authorAvatarUrl} />
                      <span className="c4a-comment-who">
                        <strong>{comment.authorName || copy.unknownAuthor}</strong>
                        <span className="c4a-muted">{formatDate(comment.createdAt)}</span>
                      </span>
                      {comment.sentToAssistant || assistantReplied(comment) ? (
                        <span title={copy.sentToAssistant}>
                          <AssistantAvatar small />
                        </span>
                      ) : null}
                    </span>
                    <span
                      className="c4a-comment-text"
                      data-resolved={Boolean(comment.resolvedAt) || undefined}
                    >
                      {comment.body}
                    </span>
                    <span className="c4a-muted c4a-truncate">
                      {[
                        comment.resolvedAt ? copy.resolved : '',
                        comment.target.label,
                        replies
                          ? (replies === 1 ? copy.replyOne : copy.replies).replace(
                              '{{count}}',
                              String(replies),
                            )
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </button>
                  {canWrite ? (
                    <div className="c4a-comment-item-actions">
                      {comment.access?.resolve === false ? null : (
                        <IconButton
                          label={comment.resolvedAt ? copy.reopen : copy.resolve}
                          onClick={() => onResolve(comment.id, !comment.resolvedAt)}
                        >
                          {comment.resolvedAt ? <UndoIcon /> : <CheckIcon />}
                        </IconButton>
                      )}
                      {comment.access?.remove === false ? null : (
                        <IconButton label={copy.delete} onClick={() => onDelete(comment.id)}>
                          <TrashIcon />
                        </IconButton>
                      )}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}

function randomId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)
}

/** In-memory comments, plus a way to post the assistant's answers into a thread. */
export type LocalComments = CanvasCommentsAdapter & {
  replyAsAssistant: (commentId: string, body: string) => void
  /** Replaces the list (comments read again from where they are saved). */
  load: (comments: readonly CanvasComment[]) => void
}

/**
 * Comments kept in memory (lost on reload): a quick start, a demo, or the base of an adapter that
 * also saves somewhere. `authorName` signs new comments and replies.
 */
export function useLocalComments({
  authorName = null,
  initial = [],
}: {
  authorName?: string | null
  initial?: readonly CanvasComment[]
} = {}): LocalComments {
  const [comments, setComments] = useState<readonly CanvasComment[]>(initial)
  const update = useCallback((id: string, change: (comment: CanvasComment) => CanvasComment) => {
    setComments((current) =>
      current.map((comment) => (comment.id === id ? change(comment) : comment)),
    )
  }, [])
  return useMemo(
    () => ({
      comments,
      add: (draft) => {
        const comment: CanvasComment = {
          id: randomId(),
          artboardId: draft.artboardId,
          path: draft.path,
          target: draft.target,
          body: draft.body,
          authorName,
          createdAt: new Date().toISOString(),
          resolvedAt: null,
          ...(draft.sentToAssistant ? { sentToAssistant: true } : {}),
        }
        setComments((current) => [...current, comment])
        return comment
      },
      reply: (commentId, reply) =>
        update(commentId, (comment) => ({
          ...comment,
          replies: [
            ...(comment.replies ?? []),
            {
              id: randomId(),
              author: 'user',
              authorName,
              body: reply.body,
              createdAt: new Date().toISOString(),
              ...(reply.sentToAssistant ? { sentToAssistant: true } : {}),
            },
          ],
        })),
      edit: (commentId, body) => update(commentId, (comment) => ({ ...comment, body })),
      resolve: (commentId, resolved) =>
        update(commentId, (comment) => ({
          ...comment,
          resolvedAt: resolved ? new Date().toISOString() : null,
        })),
      remove: (commentId) =>
        setComments((current) => current.filter((comment) => comment.id !== commentId)),
      replyAsAssistant: (commentId, body) =>
        update(commentId, (comment) => ({
          ...comment,
          replies: [
            ...(comment.replies ?? []),
            {
              id: randomId(),
              author: 'assistant',
              authorName: null,
              body,
              createdAt: new Date().toISOString(),
            },
          ],
        })),
      load: (list) => setComments(list),
    }),
    [comments, authorName, update],
  )
}
