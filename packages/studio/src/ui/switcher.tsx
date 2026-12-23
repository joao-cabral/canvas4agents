// The switchers on the canvas: the current name with a chevron opens the list (projects, the
// project's canvas files or the file's artboards), with New and Duplicate / Rename / Delete per
// row, and the Canvas / Page toggle.
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  MenuItem,
  MenuSeparator,
  MoreIcon,
  PlusIcon,
  Popover,
  TrashIcon,
  usePopover,
} from 'canvas4agents/react'
import { type FormEvent, type ReactNode, useRef, useState } from 'react'
import { PlacePanel, type PlaceProps, placeLabel } from './place.js'

function icon(paths: ReactNode) {
  // biome-ignore lint/correctness/noComponentHookFactories: each icon is made once at module load.
  return function Icon({ size = 16 }: { size?: number }) {
    return (
      <svg
        aria-hidden="true"
        fill="none"
        height={size}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        viewBox="0 0 24 24"
        width={size}
      >
        {paths}
      </svg>
    )
  }
}

export const FileIcon = icon(
  <>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
  </>,
)
export const FolderIcon = icon(
  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
)
export const PencilIcon = icon(<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />)
export const ChevronLeftIcon = icon(<path d="M15 6l-6 6 6 6" />)
export const ChevronRightIcon = icon(<path d="M9 6l6 6-6 6" />)
export const GridIcon = icon(
  <>
    <rect height="7" rx="1.5" width="7" x="3.5" y="3.5" />
    <rect height="7" rx="1.5" width="7" x="13.5" y="3.5" />
    <rect height="7" rx="1.5" width="7" x="3.5" y="13.5" />
    <rect height="7" rx="1.5" width="7" x="13.5" y="13.5" />
  </>,
)
export const SquareIcon = icon(<rect height="16" rx="2" width="16" x="4" y="4" />)

export type ViewMode = 'canvas' | 'page'

export type SwitcherItem = {
  id: string
  /** What the list shows (`group · name` for an artboard of a group). */
  label: string
  /** The name alone, as Rename edits it. */
  name: string
}

export type SwitcherProps = {
  items: readonly SwitcherItem[]
  currentId: string | undefined
  onChoose: (id: string) => void
  /** Without it, the list has no New, and rows no actions (projects). */
  onCreate?: () => void
  onDuplicate?: (id: string) => void
  onRename?: (id: string, name: string) => void
  onDelete?: (id: string) => void
  /** Where the canvas is saved, after the files. */
  place?: PlaceProps | undefined
  /** Classes of the trigger (`c4a-tool` in a pill). */
  triggerClassName?: string
  noun?: 'artboard' | 'file' | 'project'
}

const WORDS = {
  artboard: {
    list: 'Artboards',
    none: 'No artboard',
    create: 'New artboard',
    rename: 'Rename artboard',
    remove: 'Its HTML is deleted too. You cannot undo this.',
  },
  file: {
    list: 'Canvas files',
    none: 'No file',
    create: 'New file',
    rename: 'Rename file',
    remove: 'Its artboards and comments are deleted too. You cannot undo this.',
  },
  project: {
    list: 'Projects',
    none: 'No project',
    create: '',
    rename: '',
    remove: '',
  },
} as const

type Dialog = { kind: 'rename' | 'delete'; item: SwitcherItem }

/** The current item's name with a chevron; opens the list. */
export function Switcher({
  items,
  currentId,
  onChoose,
  onCreate,
  onDuplicate,
  onRename,
  onDelete,
  place,
  triggerClassName = 'c4a-tool',
  noun = 'artboard',
}: SwitcherProps) {
  const words = WORDS[noun]
  const menu = usePopover()
  const more = usePopover()
  const [moreFor, setMoreFor] = useState<SwitcherItem>()
  const [dialog, setDialog] = useState<Dialog>()
  const [draft, setDraft] = useState('')
  const [placeOpen, setPlaceOpen] = useState(false)
  const current = items.find((item) => item.id === currentId)
  const moreOpen = useRef(false)
  moreOpen.current = more.open
  const actions = Boolean(onDuplicate || onRename || onDelete)

  const closeAll = () => {
    more.setOpen(false)
    menu.setOpen(false)
  }
  const openDialog = (kind: Dialog['kind'], item: SwitcherItem) => {
    closeAll()
    setDraft(item.name)
    setDialog({ kind, item })
  }
  const submitRename = (event: FormEvent) => {
    event.preventDefault()
    const name = draft.trim()
    if (!dialog || !name) return
    if (name !== dialog.item.name) onRename?.(dialog.item.id, name)
    setDialog(undefined)
  }

  return (
    <>
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        className={`${triggerClassName} c4a-studio-switcher-trigger`}
        data-noun={noun}
        disabled={!items.length}
        onClick={() => menu.setOpen(!menu.open)}
        ref={menu.anchor}
        title={words.list}
        type="button"
      >
        {noun === 'file' ? <FileIcon size={13} /> : null}
        {noun === 'project' ? <FolderIcon size={13} /> : null}
        <span className="c4a-studio-switcher-name">{current?.label ?? words.none}</span>
        <ChevronDownIcon size={12} />
      </button>
      <Popover
        align="start"
        anchor={menu.anchor}
        className="c4a-studio-switcher-menu"
        label={words.list}
        // The row menu is another layer: a click in it is outside this one.
        onOpenChange={(open) => {
          if (open || !moreOpen.current) menu.setOpen(open)
        }}
        open={menu.open}
        role="menu"
      >
        {items.map((item) => (
          <div
            className="c4a-studio-switcher-row"
            data-open={moreFor?.id === item.id && more.open}
            key={item.id}
          >
            <MenuItem
              checked={item.id === currentId}
              icon={item.id === currentId ? <CheckIcon /> : null}
              onSelect={() => {
                closeAll()
                onChoose(item.id)
              }}
            >
              {item.label}
            </MenuItem>
            {actions ? (
              <button
                aria-label={`More for ${item.label}`}
                className="c4a-icon-button c4a-studio-switcher-more"
                onClick={(event) => {
                  more.anchor.current = event.currentTarget
                  setMoreFor(item)
                  more.setOpen(!(more.open && moreFor?.id === item.id))
                }}
                tabIndex={-1}
                title="More"
                type="button"
              >
                <MoreIcon size={14} />
              </button>
            ) : null}
          </div>
        ))}
        {onCreate ? (
          <>
            <MenuSeparator />
            <MenuItem
              icon={<PlusIcon />}
              onSelect={() => {
                closeAll()
                onCreate()
              }}
            >
              {words.create}
            </MenuItem>
          </>
        ) : null}
        {place ? (
          <>
            <MenuSeparator />
            <MenuItem
              icon={<FolderIcon />}
              onSelect={() => {
                closeAll()
                setPlaceOpen(true)
              }}
            >
              {placeLabel(place.place)}
            </MenuItem>
          </>
        ) : null}
      </Popover>
      {place ? (
        <Popover
          align="start"
          anchor={menu.anchor}
          className="c4a-studio-share-menu"
          label="Where the canvas is saved"
          onOpenChange={setPlaceOpen}
          open={placeOpen}
          role="dialog"
        >
          <PlacePanel {...place} onClose={() => setPlaceOpen(false)} />
        </Popover>
      ) : null}
      <Popover
        align="start"
        anchor={more.anchor}
        label={moreFor ? `${moreFor.label} actions` : words.list}
        onOpenChange={more.setOpen}
        open={more.open && Boolean(moreFor)}
        role="menu"
      >
        {moreFor ? (
          <>
            {onDuplicate ? (
              <MenuItem
                icon={<CopyIcon />}
                onSelect={() => {
                  closeAll()
                  onDuplicate(moreFor.id)
                }}
              >
                Duplicate
              </MenuItem>
            ) : null}
            {onRename ? (
              <MenuItem icon={<PencilIcon />} onSelect={() => openDialog('rename', moreFor)}>
                Rename
              </MenuItem>
            ) : null}
            {onDelete ? (
              <MenuItem
                danger
                disabled={noun === 'file' && items.length < 2}
                icon={<TrashIcon />}
                onSelect={() => openDialog('delete', moreFor)}
              >
                Delete
              </MenuItem>
            ) : null}
          </>
        ) : null}
      </Popover>
      <Popover
        align="start"
        anchor={menu.anchor}
        className="c4a-studio-dialog"
        label={dialog?.kind === 'delete' ? `Delete ${dialog.item.label}` : words.rename}
        onOpenChange={(open) => {
          if (!open) setDialog(undefined)
        }}
        open={Boolean(dialog)}
        role="dialog"
      >
        {dialog?.kind === 'rename' ? (
          <form onSubmit={submitRename}>
            <p className="c4a-popover-title">{words.rename}</p>
            <input
              aria-label="Name"
              className="c4a-input"
              maxLength={200}
              onChange={(event) => setDraft(event.target.value)}
              onFocus={(event) => event.currentTarget.select()}
              value={draft}
            />
            <div className="c4a-studio-dialog-buttons">
              <button className="c4a-button" onClick={() => setDialog(undefined)} type="button">
                Cancel
              </button>
              <button
                className="c4a-button c4a-button-primary"
                disabled={!draft.trim()}
                type="submit"
              >
                Rename
              </button>
            </div>
          </form>
        ) : dialog ? (
          <div>
            <p className="c4a-popover-title">Delete {dialog.item.label}?</p>
            <p className="c4a-studio-dialog-text">{words.remove}</p>
            <div className="c4a-studio-dialog-buttons">
              <button className="c4a-button" onClick={() => setDialog(undefined)} type="button">
                Cancel
              </button>
              <button
                className="c4a-button c4a-studio-button-danger"
                onClick={() => {
                  onDelete?.(dialog.item.id)
                  setDialog(undefined)
                }}
                type="button"
              >
                Delete
              </button>
            </div>
          </div>
        ) : null}
      </Popover>
    </>
  )
}

/** Canvas (every artboard) or Page (one at a time). */
export function ViewToggle({
  mode,
  onChange,
}: {
  mode: ViewMode
  onChange: (mode: ViewMode) => void
}) {
  return (
    <div className="c4a-studio-view-toggle">
      <button
        aria-label="Canvas"
        aria-pressed={mode === 'canvas'}
        className="c4a-tool"
        data-tooltip="Canvas: every artboard"
        data-tooltip-keys="⇧2"
        onClick={() => onChange('canvas')}
        type="button"
      >
        <GridIcon size={15} />
      </button>
      <button
        aria-label="Page"
        aria-pressed={mode === 'page'}
        className="c4a-tool"
        data-tooltip="Page: one at a time"
        data-tooltip-keys="⇧2"
        onClick={() => onChange('page')}
        type="button"
      >
        <SquareIcon size={15} />
      </button>
    </div>
  )
}
