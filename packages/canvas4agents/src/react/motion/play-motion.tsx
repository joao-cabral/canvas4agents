// Plays an artboard's animations in place, on the canvas: its first frame for a moment, then the
// movement up to its end, without opening the preview.
import { useEffect, useRef, useState } from 'react'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import { PlayIcon } from '../icons.js'

/** How long the first frame shows, so the eye has the "before" to compare. */
const BEFORE_MS = 350
const WAKE_RETRY_MS = 150
const WAKE_TRIES = 40
/** Answers of an artboard that is still waking or loading. */
const WAKING = new Set(['not_ready', 'reloaded', 'detached'])

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Whether the page's own HTML has animations to play (not only hover transitions). */
export function hasMotion(html: string): boolean {
  return /@keyframes\s|\.animate\s*\(/.test(html)
}

/**
 * Plays an artboard's animations from the start, waking it when it sleeps as a still. `false`
 * when there was nothing to play; `cancelled` stops it between steps.
 */
export async function playArtboardMotion(
  editor: () => CanvasEditor,
  artboardId: string,
  cancelled: () => boolean = () => false,
): Promise<boolean> {
  for (let tries = 0; tries < WAKE_TRIES && !cancelled(); tries++) {
    if (!editor().handles.current.has(artboardId)) editor().selectArtboard(artboardId)
    const result = await editor().send(artboardId, { type: 'motion', action: 'seek', time: 0 })
    if (result?.ok) {
      if (!result.motion?.count) return false
      await sleep(BEFORE_MS)
      if (cancelled()) return false
      return Boolean((await editor().send(artboardId, { type: 'motion', action: 'restart' }))?.ok)
    }
    if (result && !WAKING.has(result.error ?? '')) return false
    await sleep(WAKE_RETRY_MS)
  }
  return false
}

/** The "Animation" header action (`renderArtboardActions`); nothing for a page without any. */
export function PlayMotionButton({
  editor,
  artboardId,
}: {
  editor: CanvasEditor
  artboardId: string
}) {
  const latest = useRef(editor)
  latest.current = editor
  // A click while it plays starts over: only the last run goes on.
  const run = useRef(0)
  const [starting, setStarting] = useState(false)
  useEffect(
    () => () => {
      run.current++
    },
    [],
  )
  if (!hasMotion(editor.htmlOf(artboardId))) return null
  const t = editor.copy.motion
  const play = async () => {
    const own = ++run.current
    setStarting(true)
    await playArtboardMotion(
      () => latest.current,
      artboardId,
      () => run.current !== own,
    )
    if (run.current === own) setStarting(false)
  }
  return (
    <button
      aria-busy={starting}
      aria-label={t.playHere}
      className="c4a-keep-button"
      onClick={() => void play()}
      title={t.playHere}
      type="button"
    >
      <PlayIcon className="c4a-action-icon" size={14} />
      <span className="c4a-action-label">{t.action}</span>
    </button>
  )
}
