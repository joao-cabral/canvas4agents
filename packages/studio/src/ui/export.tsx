// The Export menu: a format (PNG 1x or 2x, SVG, PDF, HTML, code, and GIF, WebP, MP4 or animated
// SVG for a page with animations) and what to export (this artboard, the
// selected element, every artboard of the file). The format picked last is remembered. In an
// artboard's "⋯" menu and the selection bubble the place is fixed, so the menu lists the formats.
// The top right menu also lists the project's recent exports, with Open and Reveal when the host
// or the server can. Where the file goes: "Save as…" by default (the person picks the folder and
// the name in a save dialog), or the project's export folder.
import { EXPORT_MIME, type ExportFormat, isAnimatedFormat } from 'canvas4agents/export'
import {
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  UploadIcon,
  usePopover,
} from 'canvas4agents/react'
import { type ReactNode, useState } from 'react'
import type { StudioExport, StudioExportItem, StudioSaveAsResult } from '../api.js'

export type ExportChoice = 'png@1' | 'png@2' | Exclude<ExportFormat, 'png'>
export type ExportScope = 'artboard' | 'element' | 'all'

export type ExportRequest = {
  scope: ExportScope
  format: ExportFormat
  scale: 1 | 2
  /** PNG or WebP of an element: no page background, the element alone. */
  transparent: boolean
}

export const EXPORT_CHOICES: readonly { choice: ExportChoice; label: string; hint: string }[] = [
  { choice: 'png@2', label: 'PNG 2x', hint: 'Sharp image, twice the pixels' },
  { choice: 'png@1', label: 'PNG 1x', hint: 'Image at the page’s size' },
  { choice: 'svg', label: 'SVG', hint: 'The page inside an SVG, for browsers' },
  { choice: 'pdf', label: 'PDF', hint: 'A page per artboard, as images' },
  { choice: 'html', label: 'HTML', hint: 'The page’s code' },
  { choice: 'component', label: 'Component code', hint: 'Its HTML and only the CSS it uses' },
]

/** Offered for an artboard with animations. */
export const ANIMATION_CHOICES: typeof EXPORT_CHOICES = [
  { choice: 'gif', label: 'GIF', hint: 'Opens anywhere: chats, docs, READMEs' },
  { choice: 'webp', label: 'Animated WebP', hint: 'Lighter and sharper, for the web' },
  { choice: 'mp4', label: 'MP4', hint: 'A video, for social media and slides' },
  { choice: 'animated-svg', label: 'Animated SVG', hint: 'Light, sharp at any size, for browsers' },
]

const STORAGE_KEY = 'c4a-studio-export-format'
const DESTINATION_KEY = 'c4a-studio-export-destination'

/** Where an export goes: a place the person picks ("Save as…"), or the project's export folder. */
export type ExportDestination = 'choose' | 'project'

let rememberedDestination: ExportDestination | undefined

/** The destination picked last on this page (storage when it works), else "Save as…". */
export function savedDestination(): ExportDestination {
  if (rememberedDestination) return rememberedDestination
  try {
    if (localStorage.getItem(DESTINATION_KEY) === 'project') return 'project'
  } catch {}
  return 'choose'
}

/** Remembers the destination picked. */
export function rememberDestination(destination: ExportDestination): void {
  rememberedDestination = destination
  try {
    localStorage.setItem(DESTINATION_KEY, destination)
  } catch {}
}

/** The Export menu's choice of destination, offered when the project can keep exports. */
export type ExportDestinations = {
  value: ExportDestination
  onChange: (destination: ExportDestination) => void
}

/** The last choice of this page: where storage throws (a sandboxed MCP App), it is the memory. */
let remembered: ExportChoice | undefined

function savedChoice(): ExportChoice {
  if (remembered) return remembered
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    const known = [...EXPORT_CHOICES, ...ANIMATION_CHOICES]
    if (known.some((item) => item.choice === saved)) return saved as ExportChoice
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
    transparent: (png || choice === 'webp') && scope === 'element' && transparent,
  }
}

export type ExportScopes = {
  /** The artboard shown (active), by name. */
  artboard?: string
  /** The selected element, by tag (`<button>`). */
  element?: string
  /** How many artboards the file has. */
  all?: number
  /** The artboard has animations: the formats that keep them are offered. */
  motion?: boolean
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
  destinations,
}: {
  scopes: ExportScopes
  busy?: boolean
  onExport: (request: ExportRequest) => void
  /** The project's recent exports, listed under the places. */
  recent?: ExportList | undefined
  /** Save as… or in the project; without it, no choice (Save as…). */
  destinations?: ExportDestinations | undefined
}) {
  const list = (
    <>
      {destinations ? <DestinationItems destinations={destinations} /> : null}
      {recent ? <RecentExports actions={recent.actions} items={recent.items} /> : null}
    </>
  )
  const [picked, setChoice] = useState(savedChoice)
  const choice = !scopes.motion && isAnimatedFormat(picked) ? 'png@2' : picked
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
        <ChoiceItems
          motion={scopes.motion}
          render={(item) => (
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
          )}
        />
        {scope === 'element' && scopes.motion ? (
          <MenuItem
            disabled={busy}
            onSelect={() => {
              pick('webp')
              onExport(exportRequest('webp', scope, true))
            }}
          >
            <ExportItemText
              hint="The element alone, no page behind it"
              label="Animated WebP, transparent"
            />
          </MenuItem>
        ) : null}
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
      <ChoiceItems
        motion={scopes.motion}
        render={(item) => (
          <MenuItem
            checked={choice === item.choice}
            key={item.choice}
            onSelect={() => pick(item.choice)}
          >
            <ExportItemText hint={item.hint} label={item.label} />
          </MenuItem>
        )}
      />
      {(png || choice === 'webp') && places.includes('element') ? (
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

/** The formats, those that keep the movement under their own label. */
function ChoiceItems({
  motion,
  render,
}: {
  motion: boolean | undefined
  render: (item: (typeof EXPORT_CHOICES)[number]) => ReactNode
}) {
  return (
    <>
      {EXPORT_CHOICES.map(render)}
      {motion ? (
        <>
          <MenuLabel>Animation</MenuLabel>
          {ANIMATION_CHOICES.map(render)}
        </>
      ) : null}
    </>
  )
}

/** The menu's two destinations, the one in use checked. */
function DestinationItems({ destinations }: { destinations: ExportDestinations }) {
  return (
    <>
      <MenuSeparator />
      <MenuLabel>Save</MenuLabel>
      <MenuItem
        checked={destinations.value === 'choose'}
        onSelect={() => destinations.onChange('choose')}
      >
        <ExportItemText hint="Pick the folder and the name" label="Save as…" />
      </MenuItem>
      <MenuItem
        checked={destinations.value === 'project'}
        onSelect={() => destinations.onChange('project')}
      >
        <ExportItemText hint=".canvas4agents/exports" label="In the project" />
      </MenuItem>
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
  destinations,
}: {
  scopes: ExportScopes
  busy?: boolean
  onExport: (request: ExportRequest) => void
  /** Recent exports to list; an action closes the menu. */
  recent?: ExportList | undefined
  /** Save as… or in the project. */
  destinations?: ExportDestinations | undefined
  menu?: ReturnType<typeof usePopover>
  /** The button's look: the top right pill or the selection bubble. */
  trigger: 'pill' | 'bubble'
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
          destinations={destinations}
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
                  {item.label
                    ? ` · ${item.label}`
                    : item.path && isAbsolutePath(item.path)
                      ? ` · ${folderName(item.path)}`
                      : ''}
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

/** Whether a path is absolute (a file saved outside the project), not relative to it. */
export const isAbsolutePath = (path: string) => /^(\/|[a-z]:[\\/]|\\\\)/i.test(path)

/** The name of the folder a path is in (`Desktop` for `/Users/ana/Desktop/home.png`). */
export function folderName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.at(-2) ?? path
}

/** The browser's save dialog (`window.showSaveFilePicker`, the File System Access API). */
export type SaveFilePicker = (options: {
  suggestedName?: string
  types?: { description?: string; accept: Record<string, string[]> }[]
  startIn?: string
  id?: string
}) => Promise<{
  name: string
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>
}>

/** The page's save dialog when the browser has one (Chrome, Edge), else undefined. */
export function browserSavePicker(
  win: Window | undefined = typeof window === 'undefined' ? undefined : window,
): SaveFilePicker | undefined {
  const picker = (win as { showSaveFilePicker?: unknown } | undefined)?.showSaveFilePicker
  return typeof picker === 'function' ? (picker.bind(win) as SaveFilePicker) : undefined
}

/** How {@link saveExported} may keep a file, in the order it tries them. */
export type SaveWays = {
  /** `project`: the project's export folder (`save`). Default `choose`: Save as…. */
  destination?: ExportDestination
  /** The host's own way (`StudioHostAdapter.download`): its save dialog, a folder of its own. */
  download?: ((name: string, blob: Blob) => unknown) | undefined
  /**
   * The Studio runs inside a host (an app around it, an MCP App): the page's own save dialog and
   * downloads may not work there, so the server's dialog (`saveAs`) is asked.
   */
  embedded?: boolean
  /** The browser's save dialog, for a page in its own tab ({@link browserSavePicker}). */
  picker?: SaveFilePicker | undefined
  /** The server's save dialog on its machine (`StudioApi.saveExportAs`). */
  saveAs?: ((name: string, blob: Blob) => Promise<StudioSaveAsResult>) | undefined
  /** The project's export folder, through the server (`StudioApi.saveExport`). */
  save?: ((name: string, blob: Blob) => Promise<StudioExport>) | undefined
}

/**
 * What became of an export: `saved` (where, and whether the server opens and reveals it; `note`
 * when it went to the project because no dialog could be shown), `downloaded` by the browser
 * (its Downloads folder), or `canceled` in a save dialog (nothing written).
 */
export type SaveOutcome =
  | { status: 'saved'; export: StudioExport; open?: boolean; note?: string }
  | { status: 'downloaded' }
  | { status: 'canceled' }

/**
 * Saves an exported file. `file` is the file, or how to make it: for the browser's save dialog it
 * is made only once the person picked where (the dialog must open while the click still counts).
 *
 * - `destination: 'project'`: the project's export folder (`save`), else a download.
 * - Save as… (default), first the host's `download`: `false` lets the browser download it, an
 *   object says where it went (`{ name?, path?, label? }`), anything else means saved.
 * - A page in its own tab (not `embedded`): the browser's save dialog (`picker`), else a
 *   download to the browser's Downloads folder.
 * - Inside a host: the server's save dialog (`saveAs`; it saves in the project when it has
 *   none), else the project's export folder (`save`), else a download.
 */
export async function saveExported(
  name: string,
  file: Blob | (() => Promise<Blob>),
  ways: SaveWays,
): Promise<SaveOutcome> {
  const blobOf = () => (typeof file === 'function' ? file() : Promise.resolve(file))
  const saved = (entry: StudioExport, open?: boolean): SaveOutcome => ({
    status: 'saved',
    export: entry,
    ...(open !== undefined ? { open } : {}),
  })
  const inProject = async (blob: Blob): Promise<SaveOutcome> => {
    if (ways.save) {
      try {
        return saved(await ways.save(name, blob))
      } catch {
        // The server could not keep it (an older one, too large): the browser downloads it.
      }
    }
    browserDownload(name, blob)
    return { status: 'downloaded' }
  }

  if (ways.destination === 'project' && ways.save) return inProject(await blobOf())

  if (ways.download) {
    const blob = await blobOf()
    const answer = await ways.download(name, blob)
    if (answer === false) {
      browserDownload(name, blob)
      return { status: 'downloaded' }
    }
    const where = (answer && typeof answer === 'object' ? answer : {}) as Record<string, unknown>
    const kept = text(where.name) ?? name
    const path = text(where.path)
    const label = text(where.label)
    return saved({
      name: kept,
      format: extensionOf(kept),
      time: Date.now(),
      ...(path ? { path } : {}),
      ...(label ? { label } : {}),
    })
  }

  if (!ways.embedded) {
    const picked = ways.picker ? await pickFile(ways.picker, name) : undefined
    if (picked === 'canceled') return { status: 'canceled' }
    const blob = await blobOf()
    if (!picked) {
      browserDownload(name, blob)
      return { status: 'downloaded' }
    }
    const writable = await picked.createWritable()
    await writable.write(blob)
    await writable.close()
    return saved({
      name: picked.name,
      format: extensionOf(picked.name),
      time: Date.now(),
      label: `Saved ${picked.name}`,
    })
  }

  const blob = await blobOf()
  if (ways.saveAs) {
    let answer: StudioSaveAsResult | undefined
    try {
      answer = await ways.saveAs(name, blob)
    } catch {
      // An older server without "Save as…": the project's folder, as before.
    }
    if (answer?.status === 'canceled') return { status: 'canceled' }
    if (answer?.export) {
      const outcome = saved(answer.export, answer.open)
      return answer.status === 'project' && outcome.status === 'saved'
        ? { ...outcome, note: answer.reason ?? 'no save dialog here' }
        : outcome
    }
  }
  return inProject(blob)
}

/**
 * Opens the browser's save dialog: the file the person picked, `canceled` when they closed it, or
 * undefined when the dialog cannot open here (a frame of another site, no click to answer).
 */
async function pickFile(picker: SaveFilePicker, name: string) {
  const extension = extensionOf(name)
  const type = EXPORT_TYPES[extension]
  try {
    return await picker({
      suggestedName: name,
      ...(type
        ? {
            types: [
              {
                description: `${extension.toUpperCase()} file`,
                accept: { [type]: [`.${extension}`] },
              },
            ],
          }
        : {}),
      // The browser remembers the folder picked last under this id; Downloads the first time.
      id: 'canvas4agents-export',
      startIn: 'downloads',
    })
  } catch (error) {
    if ((error as { name?: unknown } | null)?.name === 'AbortError') return 'canceled' as const
    return undefined
  }
}

const EXPORT_TYPES: Record<string, string> = EXPORT_MIME

/**
 * The status line after an export: the host's label, else where it went ("Saved home.png in
 * Desktop", "Exported home.png in .canvas4agents/exports", with why it is in the project when no
 * dialog could be shown), a download, or a canceled save.
 */
export function exportedStatus(name: string, outcome: SaveOutcome): string {
  if (outcome.status === 'canceled') return `Canceled: ${name} was not saved`
  if (outcome.status === 'downloaded') return `Downloaded ${name}`
  const saved = outcome.export
  if (saved.label) return saved.label
  if (saved.path && isAbsolutePath(saved.path)) {
    return `Saved ${saved.name} in ${folderName(saved.path)}`
  }
  const at = saved.path?.lastIndexOf('/') ?? -1
  const folder = saved.path && at > 0 ? saved.path.slice(0, at) : undefined
  const where = `${saved.name}${folder ? ` in ${folder}` : ''}`
  return outcome.note ? `Saved ${where} (${outcome.note})` : `Exported ${where}`
}

/** What "Reveal" is called on this machine: Finder on macOS, Explorer on Windows. */
export function revealLabel(
  platform: string = typeof navigator === 'undefined'
    ? ''
    : navigator.platform || navigator.userAgent,
): string {
  if (/mac/i.test(platform)) return 'Show in Finder'
  if (/win/i.test(platform)) return 'Show in Explorer'
  return 'Show in folder'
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
