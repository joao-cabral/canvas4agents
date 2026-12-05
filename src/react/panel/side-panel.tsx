import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useRef,
  useState,
} from 'react'

/** Initial height of the layer tree above the properties. */
const TOP_HEIGHT = 220
const TOP_MIN = 72
/** Room left for the properties below, at least. */
const BOTTOM_MIN = 160
const KEYBOARD_STEP = 24

/**
 * The settings column next to the canvas (closed by default in a design tool; it opens from an
 * artboard's or the toolbar's settings button). Put `<Inspector>` (with `<LayersPanel>` in its
 * `layers` slot) inside it.
 */
export function SidePanel({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <aside
      aria-label={label}
      className={['c4a-root c4a-side-panel', className].filter(Boolean).join(' ')}
    >
      {children}
    </aside>
  )
}

/**
 * Two stacked areas with a draggable divider (or arrow keys, with focus on it): the tree on top
 * and the properties below, each with its own scroll.
 */
export function SplitPane({
  top,
  bottom,
  label,
}: {
  top: ReactNode
  bottom: ReactNode
  label: string
}) {
  const box = useRef<HTMLDivElement>(null)
  const [topHeight, setTopHeight] = useState(TOP_HEIGHT)
  const drag = useRef<{ y: number; height: number } | null>(null)

  const clamp = useCallback((height: number) => {
    const total = box.current?.clientHeight ?? 0
    const max = total ? Math.max(TOP_MIN, total - BOTTOM_MIN) : height
    return Math.min(max, Math.max(TOP_MIN, height))
  }, [])

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, height: topHeight }
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current
    if (from) setTopHeight(clamp(from.height + event.clientY - from.y))
  }
  function onPointerUp() {
    drag.current = null
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    // The divider's arrows do not reach the canvas shortcuts.
    event.stopPropagation()
    const delta = event.key === 'ArrowUp' ? -KEYBOARD_STEP : KEYBOARD_STEP
    setTopHeight((height) => clamp(height + delta))
  }

  return (
    <div className="c4a-split" ref={box}>
      <div className="c4a-split-top" style={{ height: topHeight }}>
        {top}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: <hr> takes no focus or drag; the divider is interactive. */}
      <div
        aria-label={label}
        aria-orientation="horizontal"
        aria-valuemax={(box.current?.clientHeight ?? TOP_HEIGHT) - BOTTOM_MIN}
        aria-valuemin={TOP_MIN}
        aria-valuenow={topHeight}
        className="c4a-splitter"
        onKeyDown={onKeyDown}
        onPointerCancel={onPointerUp}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        role="separator"
        tabIndex={0}
      />
      <div className="c4a-split-bottom">{bottom}</div>
    </div>
  )
}
