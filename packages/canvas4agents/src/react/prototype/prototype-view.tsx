import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ArtboardCommand, ArtboardMotion } from '../../protocol.js'
import { createArtboardSrcDoc } from '../../srcdoc.js'
import type { ArtboardFrameBridge } from '../frame/artboard-frame.js'
import { artboardWidth, viewHeight } from '../frame/viewport.js'
import type { CanvasCopy } from '../i18n/index.js'
import {
  ArrowLeftIcon,
  MonitorIcon,
  PauseIcon,
  PhoneIcon,
  PlayIcon,
  RestartIcon,
} from '../icons.js'
import type { CanvasViewport } from '../types.js'
import { useArtboardChannel } from '../use-artboard-channel.js'
import { pageBreakpoints } from './breakpoints.js'
import {
  CompareSizes,
  comparedSizes,
  RULER_BOTTOM,
  RULER_HEIGHT,
  RULER_SIDE,
  rulerRange,
  useGlidingWidth,
  WidthRuler,
} from './responsive.js'

/**
 * A layer above that owns its own Escape (an open dialog, menu or listbox). The preview itself is
 * a dialog and does not count.
 */
const OPEN_OVERLAY_SELECTOR = [
  '[role="dialog"]:not([data-state="closed"])',
  '[role="alertdialog"]:not([data-state="closed"])',
  '[role="menu"]',
  '[role="listbox"][data-state="open"]',
].join(',')

/** Ways to see the page at other widths: dragging its edge, or several screens at once. */
export type PreviewSizes = 'ruler' | 'compare'

export type PrototypeViewProps = {
  name: string
  html: string
  /** Desktop width of the artboard. Default 1280. */
  width?: number
  initialViewport?: CanvasViewport
  copy: CanvasCopy
  onClose: () => void
  /** What it opens on. Default `page`. */
  initialView?: 'page' | PreviewSizes
  /** Same bridge options as the canvas (CSP, base CSS…). */
  bridge?: ArtboardFrameBridge
}

/** How often the animations' position is read: while they play, and at rest (one may start). */
const MOTION_PLAYING_MS = 80
const MOTION_IDLE_MS = 600

type MotionAction = NonNullable<Extract<ArtboardCommand, { type: 'motion' }>['action']>

/**
 * Preview mode: one artboard, interactive, filling its container (position it over the canvas),
 * scrolling inside itself, with links to sections working (the bridge in `prototype` mode does
 * the scrolling) and, when the page has animations, controls to play and move them. Its responsive
 * views show the page at other widths. No selection or editing, and nothing here changes the
 * artboard. Escape (here or inside the page) closes it.
 */
export function PrototypeView({
  name,
  html,
  width,
  initialViewport = 'desktop',
  initialView = 'page',
  copy,
  onClose,
  bridge,
}: PrototypeViewProps) {
  const [viewport, setViewport] = useState(initialViewport)
  const [view, setView] = useState<'page' | PreviewSizes>(initialView)
  const [dragging, setDragging] = useState(false)
  const desktopWidth = artboardWidth(width, 'desktop')
  const ruler = useGlidingWidth(artboardWidth(width, initialViewport))
  const breakpoints = useMemo(() => pageBreakpoints(html), [html])
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const own = box.current
      const above = Array.from(document.querySelectorAll(OPEN_OVERLAY_SELECTOR)).some(
        (overlay) => own && overlay !== own && !overlay.contains(own) && !own.contains(overlay),
      )
      if (!above) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const channel = useArtboardChannel(frame, (event) => {
    if (event.type === 'key' && event.key === 'Escape') onClose()
  })
  const [motion, setMotion] = useState<ArtboardMotion>()
  const moveMotion = useCallback(
    async (action?: MotionAction, time?: number) => {
      const result = await channel.send({
        type: 'motion',
        ...(action ? { action } : {}),
        ...(time !== undefined ? { time } : {}),
      })
      if (result.ok && result.motion) setMotion(result.motion)
    },
    [channel],
  )
  const playing = motion?.playing === true
  useEffect(() => {
    if (view === 'compare') return
    const timer = setInterval(() => void moveMotion(), playing ? MOTION_PLAYING_MS : MOTION_IDLE_MS)
    return () => clearInterval(timer)
  }, [moveMotion, playing, view])
  const srcDoc = useMemo(
    () =>
      createArtboardSrcDoc(html, {
        ...bridge,
        origin: window.location.origin,
        mode: 'prototype',
        viewportHeight: viewHeight(viewport),
      }),
    [html, viewport, bridge],
  )
  const measuring = view === 'ruler'
  const range = rulerRange(desktopWidth)
  const pageWidth = measuring ? ruler.width : artboardWidth(width, viewport)
  // A page wider than the container shrinks whole, like on the canvas. With the ruler the scale is
  // the widest page's, so dragging changes the width and never the zoom.
  const room = measuring ? Math.max(1, size.width - RULER_SIDE * 2) : size.width
  const scale = size.width ? Math.min(1, room / (measuring ? range.max : pageWidth)) : 1
  const mobile = !measuring && viewport === 'mobile'
  const height = measuring
    ? Math.max(1, size.height - RULER_HEIGHT - RULER_BOTTOM)
    : mobile
      ? size.height - 32
      : size.height
  const screens = comparedSizes(desktopWidth)

  const showRuler = (next?: number) => {
    if (view === 'page') ruler.set(artboardWidth(width, viewport))
    setView('ruler')
    if (next !== undefined) ruler.glide(next)
  }

  return (
    <div aria-label={name} className="c4a-root c4a-prototype" role="dialog">
      <div className="c4a-prototype-header">
        <button className="c4a-button" onClick={onClose} type="button">
          <ArrowLeftIcon size={14} />
          {copy.prototypeClose}
        </button>
        <p className="c4a-prototype-title c4a-truncate">{name}</p>
        {view === 'page' ? (
          <p className="c4a-muted c4a-truncate c4a-hide-narrow">{copy.prototypeHint}</p>
        ) : null}
        {measuring ? (
          <fieldset
            aria-label={copy.responsive.width}
            className="c4a-segmented c4a-prototype-sizes c4a-hide-narrow"
          >
            {screens.map((screen) => (
              <button
                aria-pressed={ruler.width === screen.width}
                key={screen.width}
                onClick={() => ruler.glide(screen.width)}
                type="button"
              >
                {screen.width}
              </button>
            ))}
          </fieldset>
        ) : null}
        {view === 'page' ? (
          <button
            aria-label={copy.artboardViewport}
            className="c4a-icon-button"
            onClick={() => setViewport((current) => (current === 'mobile' ? 'desktop' : 'mobile'))}
            title={copy.artboardViewport}
            type="button"
          >
            {mobile ? <PhoneIcon /> : <MonitorIcon />}
          </button>
        ) : null}
        <fieldset aria-label={copy.responsive.label} className="c4a-segmented c4a-prototype-sizes">
          <button aria-pressed={view === 'page'} onClick={() => setView('page')} type="button">
            {copy.responsive.page}
          </button>
          <button aria-pressed={measuring} onClick={() => showRuler()} type="button">
            {copy.responsive.ruler}
          </button>
          <button
            aria-pressed={view === 'compare'}
            onClick={() => setView('compare')}
            type="button"
          >
            {copy.responsive.compare}
          </button>
        </fieldset>
      </div>
      <div className="c4a-prototype-stage" ref={box}>
        {size.height && measuring ? (
          <WidthRuler
            breakpoints={breakpoints}
            copy={copy.responsive}
            max={range.max}
            min={range.min}
            onDragging={setDragging}
            onGlide={ruler.glide}
            onWidth={ruler.set}
            pageHeight={height}
            scale={scale}
            width={ruler.width}
          />
        ) : null}
        {size.height && view === 'compare' ? (
          <CompareSizes
            bridge={bridge}
            copy={copy.responsive}
            html={html}
            name={name}
            onClose={onClose}
            onOpen={(next) => showRuler(next)}
            sizes={screens}
            stage={size}
          />
        ) : null}
        {size.height && view !== 'compare' ? (
          <div
            className="c4a-prototype-page"
            data-dragging={dragging || undefined}
            data-framed={measuring || undefined}
            data-mobile={mobile || undefined}
            style={{
              width: pageWidth * scale,
              height,
              ...(measuring ? { marginTop: RULER_HEIGHT } : {}),
            }}
          >
            <iframe
              ref={frame}
              sandbox="allow-scripts"
              srcDoc={srcDoc}
              style={{
                width: pageWidth,
                height: height / scale,
                transform: `scale(${scale})`,
              }}
              title={copy.frame.replace('{{artboard}}', name)}
            />
          </div>
        ) : null}
      </div>
      {view !== 'compare' && motion?.count && motion.duration > 0 ? (
        <fieldset aria-label={copy.motion.label} className="c4a-prototype-motion">
          <button
            aria-label={playing ? copy.motion.pause : copy.motion.play}
            className="c4a-icon-button"
            onClick={() => void moveMotion(playing ? 'pause' : 'play')}
            title={playing ? copy.motion.pause : copy.motion.play}
            type="button"
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
          <button
            aria-label={copy.motion.restart}
            className="c4a-icon-button"
            onClick={() => void moveMotion('restart')}
            title={copy.motion.restart}
            type="button"
          >
            <RestartIcon />
          </button>
          <input
            aria-label={copy.motion.time}
            aria-valuetext={`${seconds(motionTime(motion))} s`}
            className="c4a-range"
            max={Math.ceil(motion.duration)}
            min={0}
            onChange={(event) => void moveMotion('seek', Number(event.currentTarget.value))}
            step={10}
            type="range"
            value={motionTime(motion)}
          />
          <span className="c4a-muted">
            {seconds(motionTime(motion))} / {seconds(motion.duration)} s
          </span>
        </fieldset>
      ) : null}
    </div>
  )
}

const seconds = (ms: number) => (ms / 1000).toFixed(2)

/** Where the time bar stands: an endless animation goes around. */
function motionTime({ time, duration, infinite }: ArtboardMotion) {
  return Math.round(infinite && time > duration ? time % duration : Math.min(time, duration))
}
