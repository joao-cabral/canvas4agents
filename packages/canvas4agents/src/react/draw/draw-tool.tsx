import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import type { CanvasCopy } from '../i18n/index.js'
import {
  artboardAt,
  type CanvasPen,
  type InkBox,
  type InkPoint,
  MIN_POINT_DISTANCE,
  pointerPressure,
  pushPoint,
  SKETCH_COLORS,
  SKETCH_SIZES,
  type SketchColor,
  type SketchSize,
  sketchStroke,
  strokeOutline,
} from './ink.js'

type Stroke = {
  artboardId: string
  rect: InkBox
  pointerId: number
  zoom: number
  points: InkPoint[]
}
type Pending = { id: number; artboardId: string; path: string; color: string }

/**
 * Takes the pointer over the canvas while the draw tool is on. A stroke starts on an artboard (a
 * press anywhere else does nothing), shows live over it in page px and, on release, goes to the
 * artboard's HTML through `editor.addSketchStroke`. Escape during a stroke drops it.
 */
export function DrawLayer({ editor }: { editor: CanvasEditor }) {
  const layer = useRef<HTMLDivElement>(null)
  const ink = useRef<SVGPathElement>(null)
  const stroke = useRef<Stroke | null>(null)
  const penRef = useRef(editor.pen)
  penRef.current = editor.pen
  const [pending, setPending] = useState<Pending[]>([])
  const nextId = useRef(0)
  const stopKeys = useRef<() => void>(undefined)
  useEffect(() => () => stopKeys.current?.(), [])

  const { camera, artboards, addSketchStroke, startSketch, rootRef } = editor

  /** Page px of the artboard → canvas px, with the camera now. */
  const transformOf = useCallback(
    (artboardId: string) => {
      const view = camera.get()
      const rect = camera.artboardRect(artboardId)
      if (!view || !rect) return undefined
      return `translate(${view.x + rect.x * view.zoom} ${view.y + rect.y * view.zoom}) scale(${view.zoom})`
    },
    [camera],
  )

  const redraw = useCallback(() => {
    const path = ink.current
    const current = stroke.current
    if (!path) return
    if (!current) {
      path.setAttribute('d', '')
      return
    }
    const pen = penRef.current
    path.setAttribute('d', strokeOutline(current.points, SKETCH_SIZES[pen.size] / current.zoom))
    path.setAttribute('fill', SKETCH_COLORS[pen.color])
    path.setAttribute('transform', transformOf(current.artboardId) ?? '')
  }, [transformOf])

  /** World px of a client point; `undefined` with no canvas. */
  const toWorld = useCallback(
    (input: { clientX: number; clientY: number }) => {
      const view = camera.get()
      const box = layer.current?.getBoundingClientRect()
      if (!view || !box) return undefined
      return {
        x: (input.clientX - box.left - view.x) / view.zoom,
        y: (input.clientY - box.top - view.y) / view.zoom,
      }
    },
    [camera],
  )

  const end = useCallback(
    (commit: boolean) => {
      const current = stroke.current
      if (!current) return
      stroke.current = null
      stopKeys.current?.()
      redraw()
      if (!commit) return
      const saved = sketchStroke(current.points, penRef.current, current.zoom)
      const id = ++nextId.current
      // Shown until the artboard answers, so the stroke does not blink out before it lands.
      setPending((list) => [
        ...list,
        { id, artboardId: current.artboardId, path: saved.path, color: saved.color },
      ])
      void addSketchStroke(current.artboardId, saved).finally(() =>
        setPending((list) => list.filter((entry) => entry.id !== id)),
      )
    },
    [addSketchStroke, redraw],
  )

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary || stroke.current) return
    // The canvas keeps the keys (Escape, ⌘Z, P), as a click on its background does.
    rootRef.current?.focus({ preventScroll: true })
    const world = toWorld(event)
    const zoom = camera.get()?.zoom
    if (!world || !zoom) return
    const rects = artboards.flatMap((artboard) => {
      const rect = camera.artboardRect(artboard.id)
      return rect ? [{ id: artboard.id, rect }] : []
    })
    const hit = artboardAt(world, rects)
    if (!hit) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    startSketch(hit.id)
    stroke.current = {
      artboardId: hit.id,
      rect: hit.rect,
      pointerId: event.pointerId,
      zoom,
      points: [
        { x: world.x - hit.rect.x, y: world.y - hit.rect.y, pressure: pointerPressure(event) },
      ],
    }
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return
      key.preventDefault()
      key.stopPropagation()
      end(false)
    }
    window.addEventListener('keydown', onKey, true)
    stopKeys.current = () => {
      window.removeEventListener('keydown', onKey, true)
      stopKeys.current = undefined
    }
    redraw()
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = stroke.current
    if (!current || event.pointerId !== current.pointerId) return
    const native = event.nativeEvent
    const samples = native.getCoalescedEvents?.() ?? []
    for (const sample of samples.length ? samples : [native]) {
      const world = toWorld(sample)
      if (!world) continue
      pushPoint(
        current.points,
        {
          x: world.x - current.rect.x,
          y: world.y - current.rect.y,
          pressure: pointerPressure(sample),
        },
        MIN_POINT_DISTANCE / current.zoom,
      )
    }
    redraw()
  }

  return (
    <div
      aria-hidden
      className="c4a-drag-layer c4a-draw-layer"
      onPointerCancel={() => end(false)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => {
        if (event.pointerId === stroke.current?.pointerId) end(true)
      }}
      ref={layer}
    >
      <svg aria-hidden="true" className="c4a-draw-ink" height="100%" width="100%">
        {pending.map((entry) => (
          <path
            d={entry.path}
            fill={entry.color}
            key={entry.id}
            transform={transformOf(entry.artboardId)}
          />
        ))}
        <path ref={ink} />
      </svg>
    </div>
  )
}

/** Color and size of the pen, in the toolbar while drawing. */
export function PenOptions({
  copy,
  pen,
  onChange,
}: {
  copy: CanvasCopy['draw']
  pen: CanvasPen
  onChange: (pen: CanvasPen) => void
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons inside the toolbar, not a form.
    <div aria-label={copy.options} className="c4a-pen-options" role="group">
      {(Object.keys(SKETCH_COLORS) as SketchColor[]).map((color) => {
        const label = `${copy.color}: ${copy.colors[color]}`
        return (
          <button
            aria-label={label}
            aria-pressed={pen.color === color}
            className="c4a-tool c4a-pen-option"
            key={color}
            onClick={() => onChange({ ...pen, color })}
            title={label}
            type="button"
          >
            <span className="c4a-pen-dot" style={{ background: SKETCH_COLORS[color] }} />
          </button>
        )
      })}
      {(Object.keys(SKETCH_SIZES) as SketchSize[]).map((size) => (
        <button
          aria-label={copy[size]}
          aria-pressed={pen.size === size}
          className="c4a-tool c4a-pen-option"
          key={size}
          onClick={() => onChange({ ...pen, size })}
          title={copy[size]}
          type="button"
        >
          <span className="c4a-pen-dot" data-size={size} />
        </button>
      ))}
    </div>
  )
}
