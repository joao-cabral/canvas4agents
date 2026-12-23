import {
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createArtboardSrcDoc } from '../../srcdoc.js'
import type { ArtboardFrameBridge } from '../frame/artboard-frame.js'
import type { CanvasCopy } from '../i18n/index.js'
import { useArtboardChannel } from '../use-artboard-channel.js'

/** Room above the page for the ruler, and around it for the handles. */
export const RULER_HEIGHT = 60
export const RULER_SIDE = 40
export const RULER_BOTTOM = 24
const NARROWEST = 320
const WIDEST = 1280
const GLIDE_MS = 480
/** Pointer px: how near a breakpoint pulls the dragged edge, and how far past it lets go. */
const PULL = 6
const HOLD = 18
const LABEL_ROOM = 38
const COMPARE_GAP = 24
const COMPARE_SIDE = 32
const COMPARE_LABEL = 30
const COMPARE_MIN_SCALE = 0.2

export type PageSize = { width: number; height: number }

/** The widths the ruler goes through for an artboard this wide. */
export function rulerRange(width: number) {
  return { min: Math.min(NARROWEST, width), max: Math.max(WIDEST, width) }
}

/** Common screens, ending in the artboard's own desktop width. */
export function comparedSizes(width: number): PageSize[] {
  return [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: Math.max(WIDEST, width), height: 800 },
  ]
}

export type RulerDrag = { last: number; held?: number }

/**
 * The width a drag shows when the pointer asks for `raw`. An edge that comes near a breakpoint, or
 * crosses it, stops there until the pointer is `HOLD` past it; leaving one never catches again, so
 * every width can be reached. `perPixel` is how much width a pointer px is worth.
 */
export function catchBreakpoint(
  drag: RulerDrag,
  raw: number,
  breakpoints: number[],
  perPixel: number,
): { width: number; drag: RulerDrag } {
  const { last, held } = drag
  if (held !== undefined) {
    return Math.abs(raw - held) <= HOLD * perPixel
      ? { width: held, drag: { last: raw, held } }
      : { width: raw, drag: { last: raw } }
  }
  const caught = breakpoints.find((at) => {
    const before = last - at
    const now = raw - at
    if (before === 0 || Math.abs(now) > HOLD * perPixel) return false
    const crossed = before * now <= 0
    return crossed || (Math.abs(now) < Math.abs(before) && Math.abs(now) <= PULL * perPixel)
  })
  return caught === undefined
    ? { width: raw, drag: { last: raw } }
    : { width: caught, drag: { last: raw, held: caught } }
}

/** The screens in one row or two, whichever shows them larger on this stage. */
export function compareLayout(sizes: PageSize[], stage: PageSize) {
  const middle = Math.ceil(sizes.length / 2)
  const fits = [[sizes], [sizes.slice(0, middle), sizes.slice(middle)]].map((rows) => {
    const across = rows.map(
      (row) =>
        (stage.width - COMPARE_SIDE * 2 - COMPARE_GAP * (row.length - 1)) /
        row.reduce((sum, size) => sum + size.width, 0),
    )
    const tall = rows.reduce((sum, row) => sum + Math.max(...row.map((size) => size.height)), 0)
    const down =
      (stage.height -
        COMPARE_SIDE * 2 -
        COMPARE_GAP * (rows.length - 1) -
        COMPARE_LABEL * rows.length) /
      tall
    return { rows, scale: Math.min(1, down, ...across) }
  }) as [{ rows: PageSize[][]; scale: number }, { rows: PageSize[][]; scale: number }]
  const best = fits[1].scale > fits[0].scale ? fits[1] : fits[0]
  return { rows: best.rows, scale: Math.max(COMPARE_MIN_SCALE, best.scale) }
}

/** A width that jumps (`set`, a drag) or passes through every px on its way (`glide`, a click). */
export function useGlidingWidth(initial: number) {
  const [width, setWidth] = useState(initial)
  const current = useRef(initial)
  const running = useRef(0)
  const set = useCallback((next: number) => {
    cancelAnimationFrame(running.current)
    current.current = next
    setWidth(next)
  }, [])
  const glide = useCallback(
    (next: number) => {
      const still =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
      if (still) return set(next)
      cancelAnimationFrame(running.current)
      const from = current.current
      let start: number | undefined
      const step = (now: number) => {
        start ??= now
        const done = Math.min(1, (now - start) / GLIDE_MS)
        const eased = done < 0.5 ? 4 * done ** 3 : 1 - (-2 * done + 2) ** 3 / 2
        current.current = Math.round(from + (next - from) * eased)
        setWidth(current.current)
        if (done < 1) running.current = requestAnimationFrame(step)
      }
      running.current = requestAnimationFrame(step)
    },
    [set],
  )
  useEffect(() => () => cancelAnimationFrame(running.current), [])
  return { width, set, glide }
}

/**
 * The measuring line over the page, its two handles and a mark per breakpoint. The page is
 * centered, so a mark stands where the page's edge is at that width.
 */
export function WidthRuler({
  width,
  min,
  max,
  scale,
  pageHeight,
  breakpoints,
  copy,
  onWidth,
  onGlide,
  onDragging,
}: {
  width: number
  min: number
  max: number
  scale: number
  pageHeight: number
  breakpoints: number[]
  copy: CanvasCopy['responsive']
  onWidth: (width: number) => void
  onGlide: (width: number) => void
  onDragging: (dragging: boolean) => void
}) {
  const drag = useRef<{ x: number; width: number; edge: RulerDrag } | undefined>(undefined)
  const marks = breakpoints.filter((at) => at > min && at <= max)
  const clamp = (value: number) => Math.round(Math.min(max, Math.max(min, value)))
  const half = (width * scale) / 2

  const handlers = (side: 1 | -1) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { x: event.clientX, width, edge: { last: width } }
      onDragging(true)
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const from = drag.current
      if (!from) return
      const perPixel = 2 / scale
      const raw = from.width + (event.clientX - from.x) * side * perPixel
      const next = catchBreakpoint(from.edge, raw, marks, perPixel)
      from.edge = next.drag
      onWidth(clamp(next.width))
    },
    onLostPointerCapture: () => {
      drag.current = undefined
      onDragging(false)
    },
  })

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 50 : 1
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? width + step
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? width - step
          : event.key === 'Home'
            ? min
            : event.key === 'End'
              ? max
              : undefined
    if (next === undefined) return
    event.preventDefault()
    onWidth(clamp(next))
  }

  let labelled = Number.NEGATIVE_INFINITY
  return (
    <div className="c4a-ruler">
      {marks.map((at) => {
        const x = (at * scale) / 2
        const label = x - labelled >= LABEL_ROOM
        if (label) labelled = x
        const name = copy.breakpoint.replace('{{width}}', String(at))
        return (
          <div
            className="c4a-ruler-mark"
            data-at={width === at || undefined}
            data-passed={width >= at || undefined}
            key={at}
          >
            <span aria-hidden style={{ left: `calc(50% - ${x}px)` }} />
            <span aria-hidden style={{ left: `calc(50% + ${x}px)` }} />
            <button
              aria-label={name}
              onClick={() => onGlide(at)}
              style={{ left: `calc(50% + ${x}px)` }}
              title={name}
              type="button"
            >
              {label ? at : '·'}
            </button>
          </div>
        )
      })}
      <div aria-hidden className="c4a-ruler-line" style={{ width: half * 2 }}>
        <span>
          {width}
          <small>px</small>
        </span>
      </div>
      <span
        aria-hidden
        className="c4a-ruler-handle"
        style={{ left: `calc(50% - ${half}px)`, height: pageHeight }}
        {...handlers(-1)}
      />
      <div
        aria-label={copy.width}
        aria-valuemax={max}
        aria-valuemin={min}
        aria-valuenow={width}
        aria-valuetext={`${width} px`}
        className="c4a-ruler-handle"
        data-side="right"
        onKeyDown={onKeyDown}
        role="slider"
        style={{ left: `calc(50% + ${half}px)`, height: pageHeight }}
        tabIndex={0}
        title={copy.dragHint}
        {...handlers(1)}
      />
    </div>
  )
}

/** The page on several screens at once, all at one scale. */
export function CompareSizes({
  name,
  html,
  sizes,
  stage,
  bridge,
  copy,
  onClose,
  onOpen,
}: {
  name: string
  html: string
  sizes: PageSize[]
  stage: PageSize
  bridge?: ArtboardFrameBridge
  copy: CanvasCopy['responsive']
  onClose: () => void
  onOpen: (width: number) => void
}) {
  const { rows, scale } = compareLayout(sizes, stage)
  return (
    <div className="c4a-compare" style={{ gap: COMPARE_GAP, padding: COMPARE_SIDE }}>
      {rows.map((row) => (
        <div key={row[0]?.width} style={{ gap: COMPARE_GAP }}>
          {row.map((size) => (
            <figure key={size.width} style={{ width: size.width * scale }}>
              <button
                onClick={() => onOpen(size.width)}
                title={copy.openInRuler.replace('{{width}}', String(size.width))}
                type="button"
              >
                {size.width}
                <small>px</small>
              </button>
              <ComparedPage
                bridge={bridge}
                html={html}
                onClose={onClose}
                scale={scale}
                size={size}
                title={`${name}, ${size.width} px`}
              />
            </figure>
          ))}
        </div>
      ))}
    </div>
  )
}

function ComparedPage({
  html,
  size,
  scale,
  title,
  bridge,
  onClose,
}: {
  html: string
  size: PageSize
  scale: number
  title: string
  bridge?: ArtboardFrameBridge
  onClose: () => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  useArtboardChannel(frame, (event) => {
    if (event.type === 'key' && event.key === 'Escape') onClose()
  })
  const srcDoc = useMemo(
    () =>
      createArtboardSrcDoc(html, {
        ...bridge,
        origin: window.location.origin,
        mode: 'prototype',
        viewportHeight: size.height,
      }),
    [html, bridge, size.height],
  )
  return (
    <div
      className="c4a-prototype-page"
      data-framed
      style={{ width: size.width * scale, height: size.height * scale }}
    >
      <iframe
        ref={frame}
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
        title={title}
      />
    </div>
  )
}
