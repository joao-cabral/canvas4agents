import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import { type HistoryOptions, type HistoryStep, pushHistory, stepHistory } from '../../history.js'

/** One document (artboard) open in the editor. */
export type CanvasDocumentEntry = {
  /** HTML of the srcdoc. Changes only when the page must reload (undo, outside change, screen). */
  frameHtml: string
  /**
   * Goes up on every reload. `frameHtml` alone is not enough: undoing back to the loaded HTML
   * leaves the same srcdoc and the iframe would keep the edited DOM.
   */
  frameKey: number
  /** Newest HTML: what the bridge answered after the last edit. */
  current: string
  /** Last HTML reported through `onChange`: getting it back as a prop is not an outside change. */
  written: string
  undo: HistoryStep[]
  redo: HistoryStep[]
}

function fresh(html: string): CanvasDocumentEntry {
  return { frameHtml: html, frameKey: 0, current: html, written: html, undo: [], redo: [] }
}

export type CanvasDocumentsOptions = {
  sources: readonly { id: string; html: string }[]
  editable: boolean
  onChange?: (id: string, html: string) => void
  /** `true` = refuse this HTML (over a size ceiling, for example). */
  isTooLarge?: (html: string) => boolean
  onTooLarge?: (id: string) => void
  history?: HistoryOptions
}

/**
 * The HTML of N documents with undo/redo per document. The iframe does not reload on every edit
 * (the bridge already changed its DOM): only undo/redo, a screen switch and a change from outside
 * replace the srcdoc. A change from outside (an agent wrote the artboard) becomes an undo step too,
 * so the person can take it back.
 */
export function useCanvasDocuments({
  sources,
  editable,
  onChange,
  isTooLarge,
  onTooLarge,
  history,
}: CanvasDocumentsOptions) {
  const options = useRef({ onChange, isTooLarge, onTooLarge, history })
  options.current = { onChange, isTooLarge, onTooLarge, history }
  const documents = useRef(new Map<string, CanvasDocumentEntry>())
  // Documents live in a ref (callbacks read the newest); the revision tells React to render.
  const [revision, rerender] = useReducer((tick: number) => tick + 1, 0)

  for (const source of sources) {
    if (!documents.current.has(source.id)) documents.current.set(source.id, fresh(source.html))
  }

  useEffect(() => {
    let changed = false
    const ids = new Set(sources.map((source) => source.id))
    for (const id of documents.current.keys()) {
      if (!ids.has(id)) {
        documents.current.delete(id)
        changed = true
      }
    }
    for (const source of sources) {
      const entry = documents.current.get(source.id)
      if (!entry || source.html === entry.current || source.html === entry.written) continue
      pushHistory(entry, source.html, options.current.history)
      entry.written = source.html
      entry.frameHtml = source.html
      entry.frameKey++
      changed = true
    }
    if (changed) rerender()
  }, [sources])

  const report = useCallback((id: string, entry: CanvasDocumentEntry) => {
    entry.written = entry.current
    options.current.onChange?.(id, entry.current)
  }, [])

  /** HTML the bridge answered after a change: one undo step. */
  const commit = useCallback(
    (id: string, html: string) => {
      const entry = documents.current.get(id)
      if (!entry || !editable || html === entry.current) return false
      if (options.current.isTooLarge?.(html)) {
        options.current.onTooLarge?.(id)
        return false
      }
      pushHistory(entry, html, options.current.history)
      report(id, entry)
      rerender()
      return true
    },
    [editable, report],
  )

  const step = useCallback(
    (id: string, direction: 'undo' | 'redo') => {
      const entry = documents.current.get(id)
      if (!entry || !editable) return false
      const html = stepHistory(entry, direction, options.current.history)
      if (html === undefined) return false
      entry.frameHtml = html
      entry.frameKey++
      report(id, entry)
      rerender()
      return true
    },
    [editable, report],
  )

  /** Reloads the document with its newest HTML (screen switch, a cancelled preview). */
  const reload = useCallback((id: string) => {
    const entry = documents.current.get(id)
    if (!entry) return
    entry.frameHtml = entry.current
    entry.frameKey++
    rerender()
  }, [])

  /** Replaces the HTML from outside the bridge: reloads and becomes one undo step. */
  const replace = useCallback(
    (id: string, html: string) => {
      const entry = documents.current.get(id)
      if (!entry || !editable || html === entry.current) return false
      if (options.current.isTooLarge?.(html)) {
        options.current.onTooLarge?.(id)
        return false
      }
      pushHistory(entry, html, options.current.history)
      entry.frameHtml = html
      entry.frameKey++
      report(id, entry)
      rerender()
      return true
    },
    [editable, report],
  )

  const read = useCallback((id: string) => documents.current.get(id), [])

  return useMemo(
    () => ({ editable, revision, read, commit, step, reload, replace }),
    [editable, revision, read, commit, step, reload, replace],
  )
}

export type CanvasDocuments = ReturnType<typeof useCanvasDocuments>
