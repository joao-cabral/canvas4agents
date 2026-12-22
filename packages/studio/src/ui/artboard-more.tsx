// The "⋯" at the end of an artboard's header actions (on the canvas and in page mode): Export, a
// submenu of formats, and Delete, which asks first. A header too narrow for its actions folds
// them (`Fold`, a container query in styles.css): the menu then lists the folded ones first.
import {
  ChevronLeftIcon,
  MenuItem,
  MenuSeparator,
  MoreIcon,
  Popover,
  TrashIcon,
  UploadIcon,
  usePopover,
} from 'canvas4agents/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type ExportDestinations, ExportMenuItems, type ExportRequest } from './export.js'

/**
 * When a header action folds into "⋯": `first` (Keep this, the findings) in a header under
 * 360 px, `last` (Design, Chat) under 260 px.
 */
export type FoldStep = 'first' | 'last'

/** A header action that folds into "⋯", where the item of the same `name` stands for it. */
export function Fold({
  name,
  step,
  children,
}: {
  name: string
  step: FoldStep
  children: ReactNode
}) {
  return (
    <span className="c4a-studio-fold" data-c4a-fold={step} data-c4a-fold-name={name}>
      {children}
    </span>
  )
}

/** The "⋯" item of a header action: an action, or a submenu shown in place of the items. */
export type FoldedItem = {
  name: string
  label: string
  icon?: ReactNode
  disabled?: boolean
  run?: () => void
  /** Its rows; call `close` after acting. */
  submenu?: (close: () => void) => ReactNode
}

/** The names of the actions next to `anchor` that its header hides (folded). */
function foldedNear(anchor: HTMLElement | null): Set<string> {
  const names = new Set<string>()
  const actions = anchor?.parentElement?.querySelectorAll<HTMLElement>('[data-c4a-fold-name]')
  for (const element of actions ?? []) {
    const name = element.dataset.c4aFoldName
    if (name && getComputedStyle(element).display === 'none') names.add(name)
  }
  return names
}

const EXPORT = ':export'
const DELETE = ':delete'

/**
 * The "⋯" button and its menu: the folded actions of `items`, **Export…** (the formats, for the
 * artboard) and **Delete…**, which deletes only from its confirmation.
 */
export function ArtboardMoreMenu({
  name,
  items,
  busy,
  onExport,
  onDelete,
  destinations,
  motion,
}: {
  /** The artboard's name. */
  name: string
  /** The header's actions that fold, in their order. */
  items: readonly FoldedItem[]
  /** An export is running: its formats wait. */
  busy?: boolean
  onExport: (request: ExportRequest) => void
  onDelete: () => void
  /** Save as… or in the project, in the Export submenu. */
  destinations?: ExportDestinations | undefined
  /** It has animations: the formats that keep them are offered. */
  motion?: boolean
}) {
  const menu = usePopover()
  const rows = useRef<HTMLDivElement>(null)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set())
  // Shown in place of the items: a folded action's submenu (its name), the formats or the
  // confirmation, until Back or the menu closes.
  const [inside, setInside] = useState<string>()
  const setOpen = (open: boolean) => {
    if (open) setFolded(foldedNear(menu.anchor.current))
    else setInside(undefined)
    menu.setOpen(open)
  }
  const close = () => setOpen(false)
  // A submenu (or the way back) replaces the rows: the keyboard starts on its first.
  useEffect(() => {
    void inside
    if (!menu.open) return
    rows.current
      ?.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])')
      ?.focus({ preventScroll: true })
  }, [inside, menu.open])

  const shown = items.filter((item) => folded.has(item.name))
  const submenu = shown.find((item) => item.name === inside && item.submenu)
  const back = (label: string) => (
    <>
      <MenuItem icon={<ChevronLeftIcon />} onSelect={() => setInside(undefined)}>
        {label}
      </MenuItem>
      <MenuSeparator />
    </>
  )
  let content: ReactNode
  if (inside === EXPORT) {
    content = (
      <>
        {back('Export')}
        <ExportMenuItems
          {...(busy !== undefined ? { busy } : {})}
          destinations={destinations}
          onExport={(request) => {
            close()
            onExport(request)
          }}
          scopes={{ artboard: name, ...(motion ? { motion } : {}) }}
        />
      </>
    )
  } else if (inside === DELETE) {
    content = (
      <>
        <p className="c4a-popover-title c4a-studio-more-confirm">Delete {name}?</p>
        <MenuItem icon={<ChevronLeftIcon />} onSelect={() => setInside(undefined)}>
          Cancel
        </MenuItem>
        <MenuItem
          danger
          icon={<TrashIcon />}
          onSelect={() => {
            close()
            onDelete()
          }}
        >
          Delete
        </MenuItem>
      </>
    )
  } else if (submenu?.submenu) {
    content = (
      <>
        {back(submenu.label)}
        {submenu.submenu(close)}
      </>
    )
  } else {
    content = (
      <>
        {shown.map((item) => (
          <MenuItem
            disabled={item.disabled}
            icon={item.icon}
            key={item.name}
            onSelect={() => {
              if (item.submenu) {
                setInside(item.name)
                return
              }
              close()
              item.run?.()
            }}
            {...(item.submenu ? { shortcut: '›' } : {})}
          >
            {item.submenu ? `${item.label}…` : item.label}
          </MenuItem>
        ))}
        {shown.length ? <MenuSeparator /> : null}
        <MenuItem icon={<UploadIcon />} onSelect={() => setInside(EXPORT)} shortcut="›">
          Export…
        </MenuItem>
        <MenuSeparator />
        <MenuItem danger icon={<TrashIcon />} onSelect={() => setInside(DELETE)}>
          Delete…
        </MenuItem>
      </>
    )
  }
  return (
    <>
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        aria-label="More actions"
        className="c4a-studio-action c4a-studio-more-action"
        onClick={() => setOpen(!menu.open)}
        ref={menu.anchor}
        title="More actions"
        type="button"
      >
        <MoreIcon size={14} />
      </button>
      <Popover
        align="end"
        anchor={menu.anchor}
        className="c4a-studio-design-menu c4a-studio-artboard-more"
        label="More actions"
        onOpenChange={setOpen}
        open={menu.open}
        role="menu"
      >
        <div ref={rows}>{content}</div>
      </Popover>
    </>
  )
}
