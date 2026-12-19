import type { CanvasEditor, CanvasKeyInput } from 'canvas4agents/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ViewMode } from './switcher.js'

/**
 * Canvas or page mode and the page shown (`ArtboardCanvas` `page`). ⇧2 switches modes (pass
 * `keyHandler` in the editor's `keyHandlers`); Escape with nothing selected goes back to the canvas.
 */
export function usePageView({
  editor,
  ids,
}: {
  editor: CanvasEditor
  /** The artboard ids, in order. */
  ids: readonly string[]
}) {
  const [chosenMode, setChosenMode] = useState<ViewMode>('canvas')
  const [pageId, setPageId] = useState<string>()
  const idsKey = ids.join('\n')
  const mode: ViewMode = ids.length ? chosenMode : 'canvas'

  // The page that went away (deleted) gives way to its neighbor.
  const lastIndex = useRef(0)
  const page =
    pageId && ids.includes(pageId)
      ? pageId
      : ids[Math.min(lastIndex.current, Math.max(0, ids.length - 1))]
  useEffect(() => {
    if (page) lastIndex.current = idsKey.split('\n').indexOf(page)
  }, [page, idsKey])

  const live = useRef({ editor, ids, mode, page })
  live.current = { editor, ids, mode, page }

  const setMode = useCallback((next: ViewMode) => {
    const { editor, ids } = live.current
    if (next === 'page') {
      const active = editor.activeArtboardId
      setPageId((current) => (active && ids.includes(active) ? active : (current ?? ids[0])))
    }
    setChosenMode(next)
  }, [])
  const toggle = useCallback(
    () => setMode(live.current.mode === 'page' ? 'canvas' : 'page'),
    [setMode],
  )

  /** Shows an artboard: the page in page mode, the camera on it on the canvas. */
  const choose = useCallback((id: string) => {
    const { editor, mode } = live.current
    if (mode === 'page') setPageId(id)
    else editor.camera.focusArtboard(id)
    editor.selectArtboard(id)
  }, [])

  // A new artboard shows up with the next state; it is chosen then.
  const [pending, setPending] = useState<string>()
  useEffect(() => {
    if (!pending || !idsKey.split('\n').includes(pending)) return
    setPending(undefined)
    choose(pending)
  }, [pending, idsKey, choose])

  // A comment thread opened from the comments panel on another artboard turns the page.
  const threadArtboard = editor.threadComment?.artboardId
  useEffect(() => {
    if (mode === 'page' && threadArtboard) setPageId(threadArtboard)
  }, [mode, threadArtboard])

  useEffect(() => {
    const extensions = editor.extensions.current
    extensions.onEscapeIdle = () => {
      if (live.current.mode !== 'page') return false
      setMode('canvas')
      return true
    }
    return () => {
      extensions.onEscapeIdle = undefined
    }
  }, [editor.extensions, setMode])

  const keyHandler = useCallback(
    (input: CanvasKeyInput) => {
      if (input.phase !== 'down' || input.meta || input.ctrl || input.alt) return false
      if (!input.shift || input.code !== 'Digit2') return false
      toggle()
      return true
    },
    [toggle],
  )

  const step = useCallback(
    (by: number) => {
      const { ids, page } = live.current
      const next = ids[(ids.indexOf(page ?? '') + by + ids.length) % ids.length]
      if (next) choose(next)
    },
    [choose],
  )

  return {
    mode,
    /** The artboard page mode shows. */
    page,
    setMode,
    toggle,
    choose,
    /** Chooses an artboard as soon as it is listed (a new one). */
    follow: setPending,
    step,
    keyHandler,
  }
}
