// Memory bench page (see bench/README.md). Query: ?n=24 artboards, ?mode=stills|live,
// ?view=overview|work. Sets `window.__benchReady = true` once every artboard has loaded its
// document (live) or shows its still, and the stills queue has gone quiet.
import 'canvas4agents/react/styles.css'
import {
  ArtboardCanvas,
  type CanvasArtboard,
  createCanvasCopy,
  useCanvasEditor,
} from 'canvas4agents/react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { SAMPLE_ARTBOARDS } from '../react/samples.js'

const params = new URLSearchParams(location.search)
const count = Math.max(1, Number(params.get('n')) || 24)
const mode = params.get('mode') === 'live' ? 'live' : 'stills'
const view = params.get('view') === 'work' ? 'work' : 'overview'

const ARTBOARDS: CanvasArtboard[] = Array.from({ length: count }, (_, index) => {
  const sample = SAMPLE_ARTBOARDS[index % SAMPLE_ARTBOARDS.length] as CanvasArtboard
  return { id: `${sample.id}-${index + 1}`, name: `${sample.name} ${index + 1}`, html: sample.html }
})
const IDS = ARTBOARDS.map((artboard) => artboard.id)
/** No thumbnail asked or answered, and no document loaded, for this long: the queue is done. */
const QUIET_MS = 4500

export type BenchCounts = {
  iframes: number
  stills: number
  blanks: number
  waking: number
  zoom: number
}

declare global {
  interface Window {
    __benchReady?: boolean
    __benchCounts?: () => BenchCounts
    __benchInfo?: { n: number; mode: string; view: string; thumbnails: number; phase: string }
  }
}

function counts(zoom: number): BenchCounts {
  const sections = [...document.querySelectorAll('.c4a-artboard')]
  return {
    iframes: document.querySelectorAll('.c4a-artboard-iframe').length,
    stills: document.querySelectorAll('.c4a-still:not(.c4a-still-blank) img').length,
    blanks: document.querySelectorAll('.c4a-still-blank').length,
    // A waking artboard has its iframe and still the still on top, until the bridge is ready.
    waking: sections.filter(
      (section) => section.querySelector('iframe') && section.querySelector('.c4a-still'),
    ).length,
    zoom,
  }
}

function Bench() {
  const copy = useMemo(() => createCanvasCopy('en'), [])
  const editor = useCanvasEditor({ artboards: ARTBOARDS, copy })
  const thumbnails = useRef({ inFlight: 0, done: 0, last: performance.now() })
  const { send } = editor
  const countedSend = useCallback<typeof send>(
    async (artboardId, command) => {
      if (command.type !== 'thumbnail') return send(artboardId, command)
      const state = thumbnails.current
      state.inFlight += 1
      state.last = performance.now()
      try {
        return await send(artboardId, command)
      } finally {
        state.inFlight -= 1
        state.done += 1
        state.last = performance.now()
      }
    },
    [send],
  )
  const benchEditor = useMemo(() => ({ ...editor, send: countedSend }), [editor, countedSend])

  const loads = useRef(editor.loads)
  const loadsChanged = useRef(performance.now())
  if (loads.current !== editor.loads) {
    loads.current = editor.loads
    loadsChanged.current = performance.now()
  }
  const camera = editor.camera

  useEffect(() => {
    let phase: 'loading' | 'focusing' | 'ready' = 'loading'
    let panned = false
    window.__benchCounts = () => counts(camera.get()?.zoom ?? 0)
    const timer = setInterval(() => {
      const now = performance.now()
      const state = thumbnails.current
      const current = counts(camera.get()?.zoom ?? 0)
      window.__benchInfo = { n: count, mode, view, thumbnails: state.done, phase }
      const quiet = state.inFlight === 0 && now - state.last > QUIET_MS
      // Fitting many artboards stops at the minimum zoom (5%) with some of them off screen: those
      // only get a still once on screen, so pan to them as a user would, then fit again.
      if (phase === 'loading' && mode === 'stills' && quiet && !current.iframes) {
        const blank = document.querySelector('.c4a-still-blank')?.closest('.c4a-artboard')
        const rect = blank && camera.artboardRect((blank as HTMLElement).dataset.artboardId ?? '')
        const zoom = camera.get()?.zoom
        if (rect && zoom) {
          camera.set({ zoom, x: 32 - rect.x * zoom, y: camera.get()?.y ?? 0 })
          panned = true
          state.last = now
          return
        }
        if (!blank && panned) {
          camera.fit()
          panned = false
          state.last = now
          return
        }
      }
      const settled =
        IDS.every((id) => (loads.current[id] ?? 0) > 0) &&
        quiet &&
        now - loadsChanged.current > QUIET_MS &&
        current.blanks === 0 &&
        current.waking === 0
      if (!settled) return
      if (phase === 'loading') {
        const done = mode === 'live' ? current.iframes === count : current.stills === count
        if (!done) return
        if (view === 'overview') {
          phase = 'ready'
        } else {
          // As when editing: open the first artboard at 100% after the canvas loaded fitted.
          phase = 'focusing'
          camera.focusArtboard(IDS[0] as string)
          loadsChanged.current = now
          return
        }
      } else if (phase === 'focusing') {
        if (!current.iframes) return
        phase = 'ready'
      }
      if (phase === 'ready') {
        window.__benchInfo = { n: count, mode, view, thumbnails: state.done, phase }
        window.__benchReady = true
        clearInterval(timer)
      }
    }, 250)
    return () => clearInterval(timer)
  }, [camera])

  return (
    <ArtboardCanvas
      alwaysLive={mode === 'live' ? IDS : undefined}
      canvasId="bench"
      editor={benchEditor}
    />
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')
createRoot(root).render(<Bench />)
