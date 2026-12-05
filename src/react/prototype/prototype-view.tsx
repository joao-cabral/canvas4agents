import { useEffect, useMemo, useRef, useState } from 'react'
import { createArtboardSrcDoc } from '../../srcdoc.js'
import type { ArtboardFrameBridge } from '../frame/artboard-frame.js'
import { artboardWidth, viewHeight } from '../frame/viewport.js'
import type { CanvasCopy } from '../i18n/index.js'
import { ArrowLeftIcon, MonitorIcon, PhoneIcon } from '../icons.js'
import type { CanvasViewport } from '../types.js'
import { useArtboardChannel } from '../use-artboard-channel.js'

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

export type PrototypeViewProps = {
  name: string
  html: string
  /** Desktop width of the artboard. Default 1280. */
  width?: number
  initialViewport?: CanvasViewport
  copy: CanvasCopy
  onClose: () => void
  /** Same bridge options as the canvas (CSP, base CSS…). */
  bridge?: ArtboardFrameBridge
}

/**
 * Preview mode: one artboard, interactive, filling its container (position it over the canvas),
 * scrolling inside itself, with links to sections working (the bridge in `prototype` mode does
 * the scrolling). No selection or editing. Escape (here or inside the page) closes it.
 */
export function PrototypeView({
  name,
  html,
  width,
  initialViewport = 'desktop',
  copy,
  onClose,
  bridge,
}: PrototypeViewProps) {
  const [viewport, setViewport] = useState(initialViewport)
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
  useArtboardChannel(frame, (event) => {
    if (event.type === 'key' && event.key === 'Escape') onClose()
  })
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
  const pageWidth = artboardWidth(width, viewport)
  // A page wider than the container shrinks whole, like on the canvas.
  const scale = size.width ? Math.min(1, size.width / pageWidth) : 1
  const mobile = viewport === 'mobile'
  const height = mobile ? size.height - 32 : size.height

  return (
    <div aria-label={name} className="c4a-root c4a-prototype" role="dialog">
      <div className="c4a-prototype-header">
        <button className="c4a-button" onClick={onClose} type="button">
          <ArrowLeftIcon size={14} />
          {copy.prototypeClose}
        </button>
        <p className="c4a-prototype-title c4a-truncate">{name}</p>
        <p className="c4a-muted c4a-truncate c4a-hide-narrow">{copy.prototypeHint}</p>
        <button
          aria-label={copy.artboardViewport}
          className="c4a-icon-button"
          onClick={() => setViewport((current) => (current === 'mobile' ? 'desktop' : 'mobile'))}
          title={copy.artboardViewport}
          type="button"
        >
          {mobile ? <PhoneIcon /> : <MonitorIcon />}
        </button>
      </div>
      <div className="c4a-prototype-stage" ref={box}>
        {size.height ? (
          <div
            className="c4a-prototype-page"
            data-mobile={mobile || undefined}
            style={{ width: pageWidth * scale, height }}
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
    </div>
  )
}
