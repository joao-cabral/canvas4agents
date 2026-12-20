// The Export menu: a format (PNG 1x or 2x, SVG, PDF, HTML) and what to export (this artboard, the
// selected element, every artboard of the file). The format picked last is remembered. In the
// artboard header and the selection bubble the place is fixed, so the menu lists the formats.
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

function savedChoice(): ExportChoice {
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
}: {
  scopes: ExportScopes
  busy?: boolean
  onExport: (request: ExportRequest) => void
}) {
  const [choice, setChoice] = useState(savedChoice)
  const [transparent, setTransparent] = useState(false)
  const pick = (next: ExportChoice) => {
    setChoice(next)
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
    </>
  )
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
}: {
  scopes: ExportScopes
  busy?: boolean
  onExport: (request: ExportRequest) => void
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
          scopes={scopes}
        />
      </Popover>
    </>
  )
}

/** Saves a file: through the host when it takes downloads, else as a browser download. */
export async function saveFile(
  name: string,
  blob: Blob,
  hostDownload?: (name: string, blob: Blob) => unknown,
): Promise<void> {
  if (hostDownload && (await hostDownload(name, blob)) !== false) return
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
