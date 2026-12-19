// The Insert panel: every insertable of the editor in sections (`CanvasInsertable.group`), with
// search, opened by the toolbar's Components button or the I key. Picking one starts the canvas's
// insert mode for it (click where it goes on an artboard); dragging one onto an artboard inserts
// it where it drops, the same flow as the toolbar's insert buttons.
import {
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { CanvasEditor, CanvasKeyInput } from '../editor/use-canvas-editor.js'
import { type CanvasInsertable, insertableLabel } from '../insert/insertables.js'
import { LIBRARY_GROUPS } from './library.js'
import { searchInsertables } from './library-insertables.js'

export type InsertPanelState = {
  open: boolean
  setOpen: (open: boolean) => void
  toggle: () => void
  close: () => void
  /**
   * Pass it in the editor's `keyHandlers`: the key (default I) opens the panel; while it is open,
   * "/" or a typed character goes to its search and Escape closes it, from an artboard too.
   */
  keyHandler: (input: CanvasKeyInput) => boolean
  /** The panel fills it while it is open. @internal */
  typeRef: { current: ((text: string) => void) | null }
}

const printable = (input: CanvasKeyInput) =>
  input.key.length === 1 && input.key !== ' ' && !input.meta && !input.ctrl && !input.alt

/** Open state and keys of an {@link InsertPanel}. Create it before the editor. */
export function useInsertPanel(
  options: { enabled?: boolean; key?: string } = {},
): InsertPanelState {
  const { enabled = true, key = 'i' } = options
  const [open, setOpen] = useState(false)
  const live = useRef({ open, enabled, key })
  live.current = { open, enabled, key }
  const typeRef = useRef<((text: string) => void) | null>(null)
  const close = useCallback(() => setOpen(false), [])
  const toggle = useCallback(() => setOpen((current) => !current), [])
  const keyHandler = useCallback((input: CanvasKeyInput) => {
    if (input.phase !== 'down') return false
    const state = live.current
    if (state.open) {
      if (input.key === 'Escape') {
        setOpen(false)
        return true
      }
      if (!printable(input) || !typeRef.current) return false
      typeRef.current(input.key === '/' ? '' : input.key)
      return true
    }
    if (!state.enabled || !printable(input) || input.shift) return false
    if (input.key.toLowerCase() !== state.key) return false
    setOpen(true)
    return true
  }, [])
  return useMemo(
    () => ({ open, setOpen, toggle, close, keyHandler, typeRef }),
    [open, toggle, close, keyHandler],
  )
}

/** Four shapes in a grid: the library of components. */
export function ComponentsIcon({ size = 16 }: { size?: number }) {
  return (
    <svg aria-hidden="true" fill="none" height={size} viewBox="0 0 24 24" width={size}>
      <g stroke="currentColor" strokeLinejoin="round" strokeWidth="1.8">
        <rect height="7" rx="1.5" width="7" x="3.5" y="3.5" />
        <circle cx="17" cy="7" r="3.6" />
        <path d="M7 13.4l3.8 6.6H3.2z" />
        <path d="M17 13.2l3.6 3.6-3.6 3.6-3.6-3.6z" />
      </g>
    </svg>
  )
}

const TOGGLE_ATTRIBUTE = 'data-c4a-insert-toggle'

/** The toolbar's Components button: pass it in `ArtboardCanvas toolbarExtras`. */
export function InsertButton({
  editor,
  state,
  disabled,
  shortcut = 'I',
}: {
  editor: CanvasEditor
  state: InsertPanelState
  disabled?: boolean
  shortcut?: string
}) {
  const label = editor.copy.library.open
  return (
    <>
      <span className="c4a-toolbar-separator" />
      <button
        aria-expanded={state.open}
        aria-label={label}
        aria-pressed={state.open}
        className="c4a-tool"
        data-tooltip={label}
        data-tooltip-keys={shortcut || undefined}
        disabled={disabled}
        onClick={state.toggle}
        type="button"
        {...{ [TOGGLE_ATTRIBUTE]: '' }}
      >
        <ComponentsIcon />
      </button>
    </>
  )
}

export type InsertPanelProps = {
  editor: CanvasEditor
  state: InsertPanelState
  /**
   * Section order; then the library's (`LIBRARY_GROUPS`), then the others in the order their
   * insertables come.
   */
  groups?: readonly string[]
  /**
   * A note per section shown when it has no insertables (loading, how to get some); the section
   * shows even when empty.
   */
  groupNotes?: Readonly<Record<string, ReactNode>>
  /** Short guidance after a pick ("Click where it goes…") or why one cannot be inserted. */
  onStatus?: (text: string) => void
  className?: string
}

/**
 * Every insertable of the editor, by section. Render it next to `ArtboardCanvas`, in the same
 * positioned container: it sits above the bottom toolbar. Shows only while `state.open`.
 */
export function InsertPanel(props: InsertPanelProps) {
  if (!props.state.open) return null
  return <OpenInsertPanel {...props} />
}

function OpenInsertPanel({
  editor,
  state,
  groups = [],
  groupNotes = {},
  onStatus,
  className,
}: InsertPanelProps) {
  const t = editor.copy.library
  const [query, setQuery] = useState('')
  const [section, setSection] = useState<string>()
  const [dragging, setDragging] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const { close } = state

  const groupOf = useCallback((entry: CanvasInsertable) => entry.group ?? t.other, [t.other])
  const sections = useMemo(() => {
    const seen = [...groups, ...Object.keys(groupNotes), ...LIBRARY_GROUPS]
    for (const entry of editor.insertables) seen.push(groupOf(entry))
    return [...new Set(seen)].filter(
      (group) =>
        group in groupNotes || editor.insertables.some((entry) => groupOf(entry) === group),
    )
  }, [groups, groupNotes, editor.insertables, groupOf])
  const shownSections = section && sections.includes(section) ? [section] : sections
  const found = useMemo(
    () =>
      searchInsertables(
        query,
        editor.insertables.map((entry) => ({
          ...entry,
          label: insertableLabel(entry, editor.copy),
        })),
      ),
    [query, editor.insertables, editor.copy],
  )

  // The search is not focused when the panel opens (the keys stay the canvas's); a click, "/" or a
  // typed character (the key handler) focuses it.
  useEffect(() => {
    state.typeRef.current = (text) => {
      search.current?.focus()
      if (text) setQuery((current) => current + text)
    }
    return () => {
      state.typeRef.current = null
    }
  }, [state.typeRef])

  // Closing with the keyboard inside the panel gives it back to the canvas, so V, H and C work.
  useEffect(() => {
    const element = panel.current
    return () => {
      const focused = document.activeElement
      if (focused === document.body || (focused && element?.contains(focused)))
        document.querySelector<HTMLElement>('.c4a-canvas')?.focus({ preventScroll: true })
    }
  }, [])

  // A drop on an artboard inserts and ends insert mode: the panel's job is done. (The drag's own
  // `dragend` may not come when the drop lands in an artboard's frame.)
  const { insertMode } = editor
  useEffect(() => {
    if (dragging && !insertMode) close()
  }, [dragging, insertMode, close])

  // Escape and a press outside close it (not the button that toggles it).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (panel.current?.contains(target) || target?.closest?.(`[${TOGGLE_ATTRIBUTE}]`)) return
      close()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [close])

  const ensureArtboard = () => {
    const first = editor.artboards[0]
    if (!editor.activeArtboardId && first) editor.selectArtboard(first.id)
  }

  const pick = (entry: CanvasInsertable) => {
    if (entry.disabled) {
      onStatus?.(entry.disabled)
      return
    }
    ensureArtboard()
    editor.toggleInsert(entry.kind, true)
    onStatus?.(t.placing.replace('{{item}}', (entry.label ?? entry.kind).toLowerCase()))
    close()
  }

  const dragStart = (event: DragEvent<HTMLButtonElement>, entry: CanvasInsertable) => {
    if (entry.disabled) {
      event.preventDefault()
      pick(entry)
      return
    }
    ensureArtboard()
    event.dataTransfer.setData('text/plain', entry.kind)
    event.dataTransfer.effectAllowed = 'copy'
    editor.toggleInsert(entry.kind, true)
    // The panel lets the drop through to the artboard under it.
    requestAnimationFrame(() => setDragging(true))
  }
  const dragEnd = (event: DragEvent<HTMLButtonElement>) => {
    setDragging(false)
    if (event.dataTransfer.dropEffect === 'none') editor.setTool('select')
  }

  const visible = shownSections.map((group) => ({
    group,
    items: found.filter((entry) => groupOf(entry) === group),
  }))
  const nothing = query && visible.every((entry) => !entry.items.length)

  return (
    <div
      aria-label={t.panel}
      className={['c4a-root c4a-insert-panel', className].filter(Boolean).join(' ')}
      data-c4a-overlay=""
      data-dragging={dragging || undefined}
      ref={panel}
      role="dialog"
    >
      <div className="c4a-insert-header">
        <input
          aria-label={t.search}
          className="c4a-insert-search"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            const first = visible.flatMap((entry) => entry.items).find((entry) => !entry.disabled)
            if (event.key === 'Enter' && first) pick(first)
          }}
          placeholder={t.search}
          ref={search}
          type="search"
          value={query}
        />
        <SectionChips
          allLabel={t.all}
          current={section}
          label={t.sections}
          onChange={setSection}
          sections={sections}
        />
      </div>
      <div className="c4a-insert-body">
        {nothing ? (
          <p className="c4a-insert-empty">
            {(section ? t.emptyIn : t.empty)
              .replace('{{query}}', query)
              .replace('{{group}}', section ?? '')}
          </p>
        ) : null}
        {visible.map(({ group, items }) => {
          const note = groupNotes[group]
          if (!items.length && (query || !note)) return null
          return (
            <section aria-label={group} className="c4a-insert-group" key={group}>
              <h3>{group}</h3>
              {items.length ? (
                <div className="c4a-insert-grid">
                  {items.map((entry) => (
                    <button
                      aria-disabled={entry.disabled ? true : undefined}
                      aria-pressed={editor.insertMode && editor.insertKind === entry.kind}
                      className="c4a-insert-item"
                      data-disabled={entry.disabled ? '' : undefined}
                      data-tooltip={entry.disabled ?? t.itemHint}
                      draggable={!entry.disabled}
                      key={entry.kind}
                      onClick={() => pick(entry)}
                      onDragEnd={dragEnd}
                      onDragStart={(event) => dragStart(event, entry)}
                      type="button"
                    >
                      <InsertPreview copy={editor.copy} entry={entry} />
                      <span className="c4a-insert-label">
                        {entry.label}
                        {entry.disabled ? <small> · {t.unavailable}</small> : null}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="c4a-insert-note">{note}</p>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}

/**
 * One chip per section plus All, in a row that scrolls sideways when the panel is narrow. Arrow
 * keys move between them (one tab stop).
 */
function SectionChips({
  sections,
  current,
  onChange,
  allLabel,
  label,
}: {
  sections: readonly string[]
  current: string | undefined
  onChange: (section: string | undefined) => void
  allLabel: string
  label: string
}) {
  const row = useRef<HTMLDivElement>(null)
  const all: (string | undefined)[] = [undefined, ...sections]
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const edge = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : -1
    if (!step && edge < 0) return
    event.preventDefault()
    const at = all.indexOf(current)
    onChange(all[edge >= 0 ? edge : (at + step + all.length) % all.length])
    requestAnimationFrame(() => {
      const chip = row.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      chip?.focus()
      chip?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
  }
  return (
    <div
      aria-label={label}
      className="c4a-insert-chips"
      onKeyDown={onKeyDown}
      ref={row}
      role="toolbar"
    >
      {all.map((section) => (
        <button
          aria-pressed={section === current}
          className="c4a-insert-chip"
          key={section ?? ''}
          onClick={() => onChange(section)}
          tabIndex={section === current ? 0 : -1}
          type="button"
        >
          {section ?? allLabel}
        </button>
      ))}
    </div>
  )
}

const TILE_WIDTH = 120
const TILE_HEIGHT = 68
const DEFAULT_PREVIEW_WIDTH = 480
/** Empty containers are invisible: their previews outline them. */
const EMPTY_OUTLINE =
  '.stage :is([data-component],[data-c4a-column]):empty{outline:1px dashed color-mix(in srgb,currentColor 35%,transparent);outline-offset:-1px;min-height:48px}'

function InsertPreview({ entry, copy }: { entry: CanvasInsertable; copy: CanvasEditor['copy'] }) {
  const html = useMemo(() => entry.html(copy), [entry, copy])
  const width = entry.preview?.width ?? DEFAULT_PREVIEW_WIDTH
  return entry.preview?.sandbox === false ? (
    <ShadowPreview html={html} width={width} />
  ) : (
    <FramePreview html={html} styles={entry.preview?.styles} width={width} />
  )
}

/**
 * HTML the app wrote itself, scaled into its tile, in a shadow root so the page's styles do not
 * reach it.
 */
function ShadowPreview({ html, width }: { html: string; width: number }) {
  const host = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' })
    const scale = Math.min(1, TILE_WIDTH / width)
    root.innerHTML = `<style>:host{all:initial;display:block;width:100%;height:100%;overflow:hidden;color:var(--c4a-fg,#18181b);font:16px/1.5 system-ui,sans-serif}.stage{width:${width}px;padding:${Math.round(8 / scale)}px;box-sizing:border-box;transform:scale(${scale});transform-origin:0 0}${EMPTY_OUTLINE}</style><div class="stage">${html}</div>`
    // Small components are centered in their tile.
    const stage = root.querySelector<HTMLElement>('.stage')
    if (stage && scale === 1) {
      stage.style.display = 'flex'
      stage.style.flexDirection = 'column'
      stage.style.alignItems = 'flex-start'
    }
  }, [html, width])
  return (
    <span
      aria-hidden="true"
      className="c4a-insert-preview"
      ref={host}
      style={{ height: TILE_HEIGHT }}
    />
  )
}

/**
 * HTML from people or agents: a sandboxed frame (no scripts, an opaque origin). With `styles` (its
 * page's style sheets), the page's background fills the tile.
 */
function FramePreview({
  html,
  width,
  styles = '',
}: {
  html: string
  width: number
  styles?: string
}) {
  const scale = TILE_WIDTH / width
  return (
    <span aria-hidden="true" className="c4a-insert-preview" style={{ height: TILE_HEIGHT }}>
      <iframe
        sandbox=""
        srcDoc={`<!doctype html><meta charset="utf-8"><style>html{${styles ? '' : 'background:#fff;'}color-scheme:light}body{margin:0;padding:16px;overflow:hidden;color:#18181b;font:16px/1.5 system-ui,sans-serif}</style>${styles}<style>body{margin:0;padding:16px}</style>${html}`}
        style={{
          width,
          height: TILE_HEIGHT / scale,
          border: 0,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
          pointerEvents: 'none',
        }}
        tabIndex={-1}
        title="Preview"
      />
    </span>
  )
}
