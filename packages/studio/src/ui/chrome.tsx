// The Studio's controls float on the canvas as pills in the style of its toolbars, with no header
// bar. Top left: the switchers (projects, files, artboards) and the view toggle, or on an empty file
// a way to make the first artboard. Top right, left of the zoom pill: undo and redo, the agent's
// status and export. Bottom left: a short-lived status line. Page mode adds a bar above the page.
import {
  ArrowLeftIcon,
  type CanvasViewport,
  MonitorIcon,
  PhoneIcon,
  PlusIcon,
  RedoIcon,
  SlidersIcon,
  UndoIcon,
  UploadIcon,
} from 'canvas4agents/react'
import { type ReactNode, type RefObject, useEffect, useState } from 'react'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  Switcher,
  type SwitcherProps,
  type ViewMode,
  ViewToggle,
} from './switcher.js'

export type AgentBadgeStatus = 'off' | 'connecting' | 'connected' | 'closed'

const AGENT_LABELS: Record<AgentBadgeStatus, string> = {
  off: 'Agent: offline',
  connecting: 'Agent: connecting',
  connected: 'Agent: live',
  closed: 'Agent: offline',
}
const AGENT_TITLE = 'The agent sees and edits this canvas live while it is connected'

export function AgentBadge({
  status,
  compact,
  folder,
}: {
  status: AgentBadgeStatus
  compact?: boolean
  folder?: string
}) {
  const label = AGENT_LABELS[status]
  return (
    <span
      className="c4a-studio-agent"
      data-status={status}
      data-tooltip={`${label}. ${AGENT_TITLE}${folder ? ` (${folder})` : ''}`}
    >
      {compact ? label.replace('Agent: ', '') : label}
    </span>
  )
}

/** The switchers the pills and the page bar share. */
export type Switchers = {
  /** Only with more than one project. */
  projects?: SwitcherProps
  files: SwitcherProps
  artboards: SwitcherProps
}

function ProjectAndFile({
  switchers,
  triggerClassName,
  divider,
}: {
  switchers: Switchers
  triggerClassName?: string
  divider: ReactNode
}) {
  const trigger = triggerClassName ? { triggerClassName } : {}
  return (
    <>
      {switchers.projects ? (
        <>
          <Switcher {...switchers.projects} {...trigger} noun="project" />
          {divider}
        </>
      ) : null}
      <Switcher {...switchers.files} {...trigger} noun="file" />
    </>
  )
}

const SEPARATOR = <span className="c4a-toolbar-separator" />

/** Top left on an empty file: the switchers, the agent's status and a way to make an artboard. */
export function EmptyPill({
  status,
  folder,
  switchers,
}: {
  status: AgentBadgeStatus
  folder: string
  switchers: Switchers
}) {
  return (
    <div
      aria-label="Canvas"
      className="c4a-root c4a-toolbar c4a-studio-pill c4a-studio-pill-left"
      role="toolbar"
    >
      <ProjectAndFile divider={SEPARATOR} switchers={switchers} />
      {status === 'off' ? null : (
        <>
          {SEPARATOR}
          <span className="c4a-studio-pill-text">
            <AgentBadge folder={folder} status={status} />
          </span>
        </>
      )}
      {switchers.artboards.onCreate ? (
        <>
          {SEPARATOR}
          <button
            className="c4a-tool c4a-studio-pill-button"
            data-tooltip="Make a blank artboard"
            onClick={switchers.artboards.onCreate}
            type="button"
          >
            <PlusIcon size={14} />
            New artboard
          </button>
        </>
      ) : null}
    </div>
  )
}

/** Top left: the switchers and the view toggle. */
export function CanvasPill({
  switchers,
  mode,
  onModeChange,
}: {
  switchers: Switchers
  mode: ViewMode
  onModeChange: (mode: ViewMode) => void
}) {
  return (
    <div
      aria-label="Artboards and view"
      className="c4a-root c4a-toolbar c4a-studio-pill c4a-studio-pill-left"
      role="toolbar"
    >
      <ProjectAndFile divider={SEPARATOR} switchers={switchers} />
      {SEPARATOR}
      <Switcher {...switchers.artboards} />
      {SEPARATOR}
      <ViewToggle mode={mode} onChange={onModeChange} />
    </div>
  )
}

/** Undo and redo of the active artboard (the editor keeps one history per artboard). */
export type HistoryControls = {
  canUndo: boolean
  canRedo: boolean
  onStep: (direction: 'undo' | 'redo') => void
}

/** Top right, left of the canvas's zoom pill: undo and redo, the agent's status and export. */
export function ActionsPill({
  main,
  status,
  folder,
  onExport,
  canExport,
  sidePanel,
  history,
}: {
  main: RefObject<HTMLElement | null>
  /** The side panel on screen, if any: opening one moves the zoom pill. */
  sidePanel: string | null
  status: AgentBadgeStatus
  folder: string
  onExport: () => void
  canExport: boolean
  /** Null when the canvas is read-only. */
  history: HistoryControls | null
}) {
  const right = useViewBarRight(main, sidePanel)
  return (
    <div
      aria-label="History, agent and export"
      className="c4a-root c4a-toolbar c4a-studio-pill c4a-studio-pill-right"
      role="toolbar"
      style={{ right }}
    >
      {history ? (
        <>
          <button
            aria-label="Undo"
            className="c4a-tool"
            data-tooltip="Undo"
            data-tooltip-keys="⌘Z"
            disabled={!history.canUndo}
            onClick={() => history.onStep('undo')}
            type="button"
          >
            <UndoIcon size={15} />
          </button>
          <button
            aria-label="Redo"
            className="c4a-tool"
            data-tooltip="Redo"
            data-tooltip-keys="⇧⌘Z"
            disabled={!history.canRedo}
            onClick={() => history.onStep('redo')}
            type="button"
          >
            <RedoIcon size={15} />
          </button>
          {SEPARATOR}
        </>
      ) : null}
      {status === 'off' ? null : (
        <>
          <span className="c4a-studio-pill-text">
            <AgentBadge compact folder={folder} status={status} />
          </span>
          {SEPARATOR}
        </>
      )}
      <button
        aria-label="Export HTML"
        className="c4a-tool"
        data-tooltip="Export the artboard as an HTML file"
        disabled={!canExport}
        onClick={onExport}
        type="button"
      >
        <UploadIcon size={14} />
      </button>
    </div>
  )
}

/**
 * The `right` that puts a pill 8 px left of the canvas's zoom pill (`.c4a-view-bar`), whose width
 * changes with its label. A side panel narrows the canvas and moves the zoom pill, so the canvas
 * is observed too.
 */
function useViewBarRight(main: RefObject<HTMLElement | null>, sidePanel: string | null) {
  const [right, setRight] = useState(160)
  useEffect(() => {
    void sidePanel
    const bar = main.current?.querySelector<HTMLElement>('.c4a-view-bar')
    if (!bar || typeof ResizeObserver !== 'function') return
    const update = () => {
      const box = main.current?.getBoundingClientRect()
      const rect = bar.getBoundingClientRect()
      if (box && rect.width) setRight(Math.round(box.right - rect.left + 8))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(bar)
    if (main.current) observer.observe(main.current)
    if (bar.offsetParent) observer.observe(bar.offsetParent)
    return () => observer.disconnect()
  }, [main, sidePanel])
  return right
}

/** A status, or one with a button such as Undo (it stays longer). */
export type Status = string | { text: string; action: { label: string; run: () => void } }

/** How long a status line stays (errors stay until the next one). */
const STATUS_MS = 3500
const ACTION_STATUS_MS = 10_000

/** A status line at the bottom left that goes away by itself; `sticky` (an error) stays. */
export function StatusLine({
  text,
  sticky,
  at,
}: {
  text: Status | undefined
  sticky?: string | undefined
  /** When the status was set (ms): drawn again later, it shows only for the rest of its time. */
  at?: number | undefined
}) {
  const [shown, setShown] = useState<Status>()
  useEffect(() => {
    const left =
      (typeof text === 'string' ? STATUS_MS : ACTION_STATUS_MS) - (at ? Date.now() - at : 0)
    setShown(text && left > 0 ? text : undefined)
    if (!text || left <= 0) return
    const timer = setTimeout(() => setShown(undefined), left)
    return () => clearTimeout(timer)
  }, [text, at])
  const line = sticky ?? shown
  if (!line) return null
  const words = typeof line === 'string' ? line : line.text
  const action = typeof line === 'string' ? undefined : line.action
  return (
    <p aria-live="polite" className="c4a-studio-status" data-error={sticky ? true : undefined}>
      {words}
      {action ? (
        <button
          className="c4a-studio-status-action"
          onClick={() => {
            setShown(undefined)
            action.run()
          }}
          type="button"
        >
          {action.label}
        </button>
      ) : null}
    </p>
  )
}

/** The bar above the page in page mode: back, the switchers, the artboard's actions, its width. */
export function PageHeader({
  switchers,
  count,
  onBack,
  onStep,
  settingsOpen,
  onToggleSettings,
  actions,
  viewport,
  onViewport,
}: {
  switchers: Switchers
  count: number
  onBack: () => void
  onStep: (by: number) => void
  settingsOpen: boolean
  onToggleSettings: () => void
  /** The artboard's header actions, as on the canvas. */
  actions: ReactNode
  viewport: CanvasViewport
  onViewport: (viewport: CanvasViewport) => void
}) {
  const divider = <span className="c4a-studio-page-divider" />
  const trigger = 'c4a-button c4a-studio-page-switcher'
  return (
    <div aria-label="Page" className="c4a-root c4a-studio-page-header" role="toolbar">
      <button
        className="c4a-button c4a-studio-page-back"
        onClick={onBack}
        title="Back to the canvas (Esc)"
        type="button"
      >
        <ArrowLeftIcon size={14} />
        <kbd className="c4a-studio-kbd">Esc</kbd>
      </button>
      {divider}
      <ProjectAndFile divider={divider} switchers={switchers} triggerClassName={trigger} />
      {divider}
      <Switcher {...switchers.artboards} triggerClassName={trigger} />
      <button
        aria-label="Previous artboard"
        className="c4a-icon-button"
        disabled={count < 2}
        onClick={() => onStep(-1)}
        title="Previous artboard"
        type="button"
      >
        <ChevronLeftIcon size={14} />
      </button>
      <button
        aria-label="Next artboard"
        className="c4a-icon-button"
        disabled={count < 2}
        onClick={() => onStep(1)}
        title="Next artboard"
        type="button"
      >
        <ChevronRightIcon size={14} />
      </button>
      <span className="c4a-studio-spacer" />
      <button
        aria-label="Artboard settings"
        aria-pressed={settingsOpen}
        className="c4a-icon-button"
        onClick={onToggleSettings}
        title="Artboard settings"
        type="button"
      >
        <SlidersIcon size={14} />
      </button>
      {actions}
      {divider}
      <div className="c4a-studio-segmented">
        <button
          aria-label="Desktop"
          aria-pressed={viewport === 'desktop'}
          onClick={() => onViewport('desktop')}
          title="Desktop width"
          type="button"
        >
          <MonitorIcon size={14} />
        </button>
        <button
          aria-label="Mobile"
          aria-pressed={viewport === 'mobile'}
          onClick={() => onViewport('mobile')}
          title="Mobile width"
          type="button"
        >
          <PhoneIcon size={14} />
        </button>
      </div>
    </div>
  )
}
