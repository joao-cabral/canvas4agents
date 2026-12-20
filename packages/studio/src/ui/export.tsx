// The Export menu: a format (PNG 1x or 2x, SVG, PDF, HTML) and what to export (this artboard, the
// selected element, every artboard of the file). The format picked last is remembered. In the
// artboard header and the selection bubble the place is fixed, so the menu lists the formats.
// The top right menu also lists the project's recent exports, with Open and Reveal when the host
// or the server can.
import type { ExportFormat } from 'canvas4agents/export'
import {
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  UploadIcon,
  usePopover,
} from 'canvas4agents/react'
import { type ReactNode, useState } from 'react'
import type { StudioExport, StudioExportItem } from '../api.js'

export type ExportChoice = 'png@1' | 'png@2' | 'svg' | 'pdf' | 'html'
export type ExportScope = 'artboard' | 'element' | 'all'

export type ExportRequest = {
  scope: ExportScope
  format: ExportFormat
  scale: 1 | 2
  /** PNG of an element: no page background, the element alone. */
  transparent: boolean
}

export const EXPORT_CHOICES: readonly { choice: ExportChoice; label: string; hint: string }[] = [
  { choice: 'png@2', label: 'PNG 2x', hint: 'Sharp image, twice the pixels' },
  { choice: 'png@1', label: 'PNG 1x', hint: 'Image at the page’s size' },
  { choice: 'svg', label: 'SVG', hint: 'The page inside an SVG, for browsers' },
  { choice: 'pdf', label: 'PDF', hint: 'A page per artboard, as images' },
  { choice: 'html', label: 'HTML', hint: 'The page’s code' },
]

const STORAGE_KEY = 'c4a-studio-export-format'

/** The last choice of this page: where storage throws (a sandboxed MCP App), it is the memory. */
let remembered: ExportChoice | undefined

function savedChoice(): ExportChoice {
  if (remembered) return remembered
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (EXPORT_CHOICES.some((item) => item.choice === saved)) return saved as ExportChoice
  } catch {}
  return 'png@2'
}

/** The request for a choice of format. */
export function exportRequest(
  choice: ExportChoice,
  scope: ExportScope,
  transparent = false,
): ExportRequest {
  const png = choice === 'png@1' || choice === 'png@2'
  return {
    scope,
    format: png ? 'png' : (choice as ExportFormat),
    scale: choice === 'png@1' ? 1 : 2,
    transparent: png && scope === 'element' && transparent,
  }
}

export type ExportScopes = {
  /** The artboard shown (active), by name. */
  artboard?: string
  /** The selected element, by tag (`<button>`). */
  element?: string
  /** How many artboards the file has. */
  all?: number
}

const SCOPE_LABELS: Record<ExportScope, (scopes: ExportScopes) => string> = {
  artboard: (scopes) => `This artboard${scopes.artboard ? ` (${scopes.artboard})` : ''}`,
  element: (scopes) => `Selected element${scopes.element ? ` ${scopes.element}` : ''}`,
  all: (scopes) => `All artboards of the file${scopes.all ? ` (${scopes.all})` : ''}`,
}

/**
 * The menu's content. With several places it is a format to pick and then a place to export; with
 * one, each format exports at once.
 */
export function ExportMenuItems({
  scopes,
  busy,
  onExport,
  recent,
}: {
  scopes: ExportScopes
  busy?: boolean
  onExport: (request: ExportRequest) => void
  /** The project's recent exports, listed under the places. */
  recent?: ExportList | undefined
}) {
  const list = recent ? <RecentExports actions={recent.actions} items={recent.items} /> : null
  const [choice, setChoice] = useState(savedChoice)
  const [transparent, setTransparent] = useState(false)
  const pick = (next: ExportChoice) => {
    setChoice(next)
    remembered = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {}
  }
  const places = (['artboard', 'element', 'all'] as const).filter((scope) =>
    scope === 'all' ? Boolean(scopes.all && scopes.all > 1) : scopes[scope] !== undefined,
  )
  if (places.length === 1) {
    const scope = places[0] as ExportScope
    return (
      <>
        <MenuLabel>{SCOPE_LABELS[scope](scopes)}</MenuLabel>
        {EXPORT_CHOICES.map((item) => (
          <MenuItem
            disabled={busy}
            key={item.choice}
            onSelect={() => {
              pick(item.choice)
              onExport(exportRequest(item.choice, scope))
            }}
          >
            <ExportItemText hint={item.hint} label={item.label} />
          </MenuItem>
        ))}
        {scope === 'element' ? (
          <MenuItem
            disabled={busy}
            onSelect={() => {
              pick('png@2')
              onExport(exportRequest('png@2', scope, true))
            }}
          >
            <ExportItemText
              hint="The element alone, no page behind it"
              label="PNG 2x, transparent"
            />
          </MenuItem>
        ) : null}
        {list}
      </>
    )
  }
  const png = choice === 'png@1' || choice === 'png@2'
  return (
    <>
      <MenuLabel>Format</MenuLabel>
      {EXPORT_CHOICES.map((item) => (
        <MenuItem
          checked={choice === item.choice}
          key={item.choice}
          onSelect={() => pick(item.choice)}
        >
          <ExportItemText hint={item.hint} label={item.label} />
        </MenuItem>
      ))}
      {png && places.includes('element') ? (
        <MenuItem checked={transparent} onSelect={() => setTransparent(!transparent)}>
          <ExportItemText hint="For the selected element" label="Transparent background" />
        </MenuItem>
      ) : null}
      <MenuSeparator />
      <MenuLabel>Export</MenuLabel>
      {places.map((scope) => (
        <MenuItem
          disabled={busy}
          key={scope}
          onSelect={() => onExport(exportRequest(choice, scope, transparent))}
        >
          {SCOPE_LABELS[scope](scopes)}
        </MenuItem>
      ))}
      {list}
    </>
  )
}

export type ExportList = {
  items: readonly StudioExportItem[]
  actions: (item: StudioExportItem) => ExportItemActions
}

function ExportItemText({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="c4a-studio-design-item">
      {label}
      <span className="c4a-studio-design-hint">{hint}</span>
    </span>
  )
}

/** A trigger and its Export menu; pass `menu` to open it from elsewhere (⇧⌘E). */
export function ExportMenu({
  scopes,
  busy,
  onExport,
  menu: given,
  trigger,
  recent,
}: {
  scopes: ExportScopes
  busy?: boolean
  onExport: (request: ExportRequest) => void
  /** Recent exports to list; an action closes the menu. */
  recent?: ExportList | undefined
  menu?: ReturnType<typeof usePopover>
  /** The button's look: the top right pill, an artboard header action or the selection bubble. */
  trigger: 'pill' | 'action' | 'bubble'
}) {
  const own = usePopover()
  const menu = given ?? own
  const toggle = () => menu.setOpen(!menu.open)
  let button: ReactNode
  if (trigger === 'pill') {
    button = (
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        aria-label="Export"
        className="c4a-tool"
        data-tooltip="Export as PNG, SVG, PDF or HTML"
        data-tooltip-keys="⇧⌘E"
        disabled={busy}
        onClick={toggle}
        ref={menu.anchor}
        type="button"
      >
        <UploadIcon size={14} />
      </button>
    )
  } else if (trigger === 'action') {
    button = (
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        aria-label="Export"
        className="c4a-studio-action"
        disabled={busy}
        onClick={toggle}
        ref={menu.anchor}
        title="Export this artboard as PNG, SVG, PDF or HTML"
        type="button"
      >
        <UploadIcon className="c4a-action-icon" size={14} />
        <span className="c4a-action-label">Export</span>
      </button>
    )
  } else {
    button = (
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        className="c4a-bubble-button"
        disabled={busy}
        onClick={toggle}
        onPointerDown={(event) => event.stopPropagation()}
        ref={menu.anchor}
        title="Export this element as PNG, SVG, PDF or HTML"
        type="button"
      >
        Export
      </button>
    )
  }
  return (
    <>
      {button}
      <Popover
        align="end"
        anchor={menu.anchor}
        className="c4a-studio-design-menu c4a-studio-export-menu"
        label="Export"
        onOpenChange={menu.setOpen}
        open={menu.open}
        role="menu"
      >
        <ExportMenuItems
          {...(busy !== undefined ? { busy } : {})}
          onExport={(request) => {
            menu.setOpen(false)
            onExport(request)
          }}
          recent={
            recent && {
              items: recent.items,
              actions: (item) => {
                const { open, reveal } = recent.actions(item)
                const closing = (action: (() => void) | undefined) =>
                  action &&
                  (() => {
                    menu.setOpen(false)
                    action()
                  })
                return { open: closing(open), reveal: closing(reveal) }
              },
            }
          }
          scopes={scopes}
        />
      </Popover>
    </>
  )
}

/** What the menu may do with a recent export; an action left out is not shown. */
export type ExportItemActions = { open?: () => void; reveal?: () => void }

/** How long ago, shortly: "just now", "5 min ago", "3 h ago", else the date. */
export function exportTime(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** The Export menu's recent exports of the project, newest first, each with Open and Reveal. */
export function RecentExports({
  items,
  actions,
}: {
  items: readonly StudioExportItem[]
  actions: (item: StudioExportItem) => ExportItemActions
}) {
  if (!items.length) return null
  return (
    <>
      <MenuSeparator />
      <MenuLabel>Recent exports</MenuLabel>
      <ul className="c4a-studio-export-recent">
        {items.map((item) => {
          const { open, reveal } = actions(item)
          return (
            <li key={item.path ?? `${item.name}@${item.time}`}>
              <span className="c4a-studio-design-item">
                <span className="c4a-studio-export-name" title={item.path ?? item.name}>
                  {item.name}
                </span>
                <span className="c4a-studio-design-hint">
                  {item.format.toUpperCase()} · {exportTime(item.time)}
                  {item.label ? ` · ${item.label}` : ''}
                </span>
              </span>
              {open ? (
                <button
                  aria-label={`Open ${item.name}`}
                  className="c4a-studio-export-action"
                  onClick={open}
                  role="menuitem"
                  tabIndex={-1}
                  title="Open"
                  type="button"
                >
                  Open
                </button>
              ) : null}
              {reveal ? (
                <button
                  aria-label={`Reveal ${item.name} in its folder`}
                  className="c4a-studio-export-action"
                  onClick={reveal}
                  role="menuitem"
                  tabIndex={-1}
                  title="Reveal in folder"
                  type="button"
                >
                  Reveal
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
    </>
  )
}

const extensionOf = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase()
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)

/**
 * Saves an exported file. A host's `download` first: `false` lets the browser download it, an
 * object says where it went (`{ name?, path?, label? }`), anything else means saved. Without
 * one, `save` (the project's export folder, through the server) and, when that fails or is
 * missing, a browser download. Returns where it went, or `undefined` for a browser download.
 */
export async function saveExported(
  name: string,
  blob: Blob,
  ways: {
    download?: ((name: string, blob: Blob) => unknown) | undefined
    save?: ((name: string, blob: Blob) => Promise<StudioExport>) | undefined
  },
): Promise<StudioExport | undefined> {
  if (ways.download) {
    const answer = await ways.download(name, blob)
    if (answer !== false) {
      const where = (answer && typeof answer === 'object' ? answer : {}) as Record<string, unknown>
      const saved = text(where.name) ?? name
      const path = text(where.path)
      const label = text(where.label)
      return {
        name: saved,
        format: extensionOf(saved),
        time: Date.now(),
        ...(path ? { path } : {}),
        ...(label ? { label } : {}),
      }
    }
  } else if (ways.save) {
    try {
      return await ways.save(name, blob)
    } catch {
      // The server could not keep it (an older one, too large): the browser downloads it.
    }
  }
  browserDownload(name, blob)
  return undefined
}

/** The status line after an export: the host's label, else the name and its folder. */
export function exportedStatus(name: string, saved: StudioExport | undefined): string {
  if (saved?.label) return saved.label
  const at = saved?.path?.lastIndexOf('/') ?? -1
  const folder = saved?.path && at > 0 ? saved.path.slice(0, at) : undefined
  return `Exported ${saved?.name ?? name}${folder ? ` in ${folder}` : ''}`
}

function browserDownload(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
