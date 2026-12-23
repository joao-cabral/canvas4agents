import {
  type ArrangeMove,
  arrange as arrangeLayout,
  contentVersion,
  type LayoutItem,
  layoutVersion,
} from 'canvas4agents/agent'
import type { CanvasArtboard } from 'canvas4agents/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { StudioApi, StudioArrangeResult, StudioArtboard } from '../api.js'

/** Versions per artboard this page had (loaded, edited, written by the agent through it). */
const SEEN_LIMIT = 50
/** Hand edits are saved this long after the last change. */
const SAVE_DELAY_MS = 300
/** A layout moved here stays shown this long after it is saved, until a state lists it. */
const LAYOUT_HOLD_MS = 3000

/** What the canvas shows of an artboard: `group · name` for a proposal. */
export const artboardLabel = (artboard: Pick<StudioArtboard, 'name' | 'group'>) =>
  artboard.group ? `${artboard.group} · ${artboard.name}` : artboard.name

function sameList(a: readonly CanvasArtboard[], b: readonly CanvasArtboard[]) {
  return (
    a.length === b.length &&
    a.every((item, index) => {
      const other = b[index]
      return (
        item.id === other?.id &&
        item.name === other.name &&
        item.html === other.html &&
        item.width === other.width &&
        item.group === other.group &&
        item.row === other.row &&
        item.column === other.column &&
        item.caption === other.caption &&
        item.basedOn === other.basedOn &&
        item.platform === other.platform &&
        item.screen === other.screen &&
        item.synced === other.synced &&
        JSON.stringify(item.matches) === JSON.stringify(other.matches)
      )
    })
  )
}

/** `current` in the order, rows and columns of `layout` (artboards it lacks go last). */
export function relayout<T extends LayoutItem>(
  current: readonly T[],
  layout: readonly LayoutItem[],
): T[] {
  const byId = new Map(current.map((item) => [item.id, item]))
  const placed = layout.flatMap((place) => {
    const item = byId.get(place.id)
    if (!item) return []
    byId.delete(place.id)
    const { row: _row, column: _column, ...rest } = item as T & { row?: string; column?: number }
    return [
      {
        ...rest,
        ...(place.row ? { row: place.row } : {}),
        ...(place.column ? { column: place.column } : {}),
      } as T,
    ]
  })
  return [...placed, ...byId.values()]
}

export type StudioArtboards = {
  artboards: CanvasArtboard[]
  /** For `useCanvasEditor`: a change made on the canvas, by hand or by the agent through it. */
  onChange: (id: string, html: string) => void
  /** Resolves once every edit made so far is saved (or failed to: see `error`). */
  settle: () => Promise<void>
  /** Makes an artboard and returns its id; it shows up with the next state. */
  create: (input?: { name?: string; html?: string; from?: string }) => Promise<string>
  rename: (id: string, name: string) => Promise<void>
  remove: (id: string) => Promise<void>
  /**
   * Moves artboards in the layout (`StudioApi.arrange`, at the layout shown): shown at once, and
   * back as the file has it on a conflict or a failure. Absent when the API cannot arrange.
   */
  arrange?: (moves: readonly ArrangeMove[]) => Promise<StudioArrangeResult>
  /** The last load or save failure, until one works. */
  error: string | undefined
}

/**
 * The artboards of one canvas file, kept in step with the backend. The page is the source of truth
 * while it is open: its edits are saved shortly after they happen, at the version it read (or one
 * it had), so a change made elsewhere is never overwritten unseen. An artboard that changes to a
 * version this page never had (the agent wrote it, or someone edited the file) is loaded again,
 * and the canvas takes it as one undo step.
 */
export function useStudioArtboards({
  api,
  file,
  listed,
}: {
  api: StudioApi
  /** The file's key. */
  file: string
  /** The file's artboards as the latest state lists them. */
  listed: readonly StudioArtboard[]
}): StudioArtboards {
  const [artboards, setArtboards] = useState<CanvasArtboard[]>([])
  const html = useRef(new Map<string, string>())
  /** The version of each artboard as the backend last reported it. */
  const server = useRef(new Map<string, string>())
  const seen = useRef(new Map<string, string[]>())
  const loading = useRef(new Set<string>())
  const saves = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const [error, setError] = useState<string>()
  const apiRef = useRef(api)
  apiRef.current = api
  const artboardsRef = useRef(artboards)
  artboardsRef.current = artboards
  /** A layout moved here, shown over the states that do not list it yet. */
  const moved = useRef<{ layout: LayoutItem[]; version: string; saved?: number }>(undefined)

  const remember = useCallback((id: string, version: string) => {
    const list = seen.current.get(id) ?? []
    if (!list.includes(version)) list.push(version)
    seen.current.set(id, list.slice(-SEEN_LIMIT))
  }, [])

  const setHtml = useCallback((id: string, text: string) => {
    html.current.set(id, text)
    setArtboards((current) =>
      current.map((artboard) => (artboard.id === id ? { ...artboard, html: text } : artboard)),
    )
  }, [])

  useEffect(() => {
    let stopped = false
    void (async () => {
      const loaded = new Map<string, string>()
      // An artboard that left the list (deleted) loads again if it comes back (an undo).
      const ids = new Set(listed.map((meta) => meta.id))
      for (const id of [...server.current.keys()]) {
        if (ids.has(id)) continue
        server.current.delete(id)
        html.current.delete(id)
      }
      for (const meta of listed) {
        if (server.current.get(meta.id) === meta.version || loading.current.has(meta.id)) continue
        if (html.current.has(meta.id) && seen.current.get(meta.id)?.includes(meta.version)) {
          server.current.set(meta.id, meta.version)
          continue
        }
        loading.current.add(meta.id)
        try {
          const read = await apiRef.current.readArtboard(file, meta.id)
          if (!read) continue
          const version = read.version || contentVersion(read.html)
          clearTimeout(saves.current.get(meta.id))
          saves.current.delete(meta.id)
          server.current.set(meta.id, version)
          remember(meta.id, version)
          html.current.set(meta.id, read.html)
          loaded.set(meta.id, read.html)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          loading.current.delete(meta.id)
        }
      }
      if (stopped && !loaded.size) return
      setArtboards((current) => {
        const next = listed.flatMap((meta): CanvasArtboard[] => {
          const text = loaded.get(meta.id) ?? current.find((item) => item.id === meta.id)?.html
          if (text === undefined) return []
          return [
            {
              id: meta.id,
              name: artboardLabel(meta),
              html: text,
              ...(meta.group ? { group: meta.group } : {}),
              ...(meta.width ? { width: meta.width } : {}),
              ...(meta.row ? { row: meta.row } : {}),
              ...(meta.column ? { column: meta.column } : {}),
              ...(meta.caption ? { caption: meta.caption } : {}),
              ...(meta.basedOn ? { basedOn: meta.basedOn } : {}),
              ...(meta.platform ? { platform: meta.platform } : {}),
              ...(meta.screen ? { screen: meta.screen } : {}),
              ...(meta.synced ? { synced: meta.synced } : {}),
              ...(meta.matches ? { matches: meta.matches } : {}),
            },
          ]
        })
        const held = moved.current
        if (held && layoutVersion(next) === held.version) moved.current = undefined
        else if (held && (!held.saved || Date.now() - held.saved < LAYOUT_HOLD_MS)) {
          const shown = relayout(next, held.layout)
          return sameList(current, shown) ? current : shown
        } else moved.current = undefined
        return sameList(current, next) ? current : next
      })
    })()
    return () => {
      stopped = true
    }
  }, [listed, file, remember])

  const save = useCallback(
    async (id: string) => {
      saves.current.delete(id)
      const text = html.current.get(id)
      if (text === undefined) return
      try {
        const result = await apiRef.current.saveArtboard(
          file,
          id,
          text,
          server.current.get(id) ?? '',
          seen.current.get(id) ?? [],
        )
        if (result.status === 'ok') {
          server.current.set(id, result.version)
          remember(id, result.version)
        }
        if (result.status === 'conflict') {
          server.current.set(id, result.version)
          remember(id, result.version)
          setHtml(id, result.html)
        }
        setError(undefined)
      } catch (cause) {
        setError(`Could not save ${id}: ${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },
    [file, remember, setHtml],
  )

  const running = useRef(new Set<Promise<void>>())
  /** Saves now what waits, and resolves once nothing is being saved. */
  const settle = useCallback(async () => {
    for (const [id, timer] of [...saves.current]) {
      clearTimeout(timer)
      const saving = save(id).finally(() => running.current.delete(saving))
      running.current.add(saving)
    }
    await Promise.all(running.current)
  }, [save])

  const onChange = useCallback(
    (id: string, text: string) => {
      remember(id, contentVersion(text))
      setHtml(id, text)
      clearTimeout(saves.current.get(id))
      saves.current.set(
        id,
        setTimeout(() => {
          const saving = save(id).finally(() => running.current.delete(saving))
          running.current.add(saving)
        }, SAVE_DELAY_MS),
      )
    },
    [remember, save, setHtml],
  )

  const remove = useCallback(
    async (id: string) => {
      clearTimeout(saves.current.get(id))
      saves.current.delete(id)
      await apiRef.current.deleteArtboard(file, id)
      html.current.delete(id)
      server.current.delete(id)
      setArtboards((current) => current.filter((artboard) => artboard.id !== id))
    },
    [file],
  )

  const create = useCallback(
    async (input: { name?: string; html?: string; from?: string } = {}) =>
      (await apiRef.current.createArtboard(file, input)).id,
    [file],
  )

  const rename = useCallback(
    async (id: string, name: string) => {
      await apiRef.current.renameArtboard(file, id, name)
    },
    [file],
  )

  const arrange = useCallback(
    async (moves: readonly ArrangeMove[]): Promise<StudioArrangeResult> => {
      const save = apiRef.current.arrange
      if (!save) throw new Error('This Studio cannot arrange the artboards.')
      const before = artboardsRef.current
      const after = arrangeLayout(before, moves)
      const layout = after.map(({ id, row, column }) => ({ id, row, column }))
      moved.current = { layout, version: layoutVersion(after) }
      setArtboards(after)
      const undo = () => {
        moved.current = undefined
        setArtboards((current) => relayout(current, before))
      }
      try {
        const result = await save.call(apiRef.current, file, moves, layoutVersion(before))
        if (result.status === 'ok') {
          moved.current = { layout, version: result.version, saved: Date.now() }
        } else {
          moved.current = undefined
          setArtboards((current) => relayout(current, result.artboards))
        }
        return result
      } catch (cause) {
        undo()
        throw cause
      }
    },
    [file],
  )

  // Saves what is waiting when the page goes away (the tab closes, another file opens).
  useEffect(() => {
    const flush = () => {
      for (const [id, timer] of saves.current) {
        clearTimeout(timer)
        void save(id)
      }
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [save])

  return {
    artboards,
    onChange,
    settle,
    remove,
    create,
    rename,
    ...(api.arrange ? { arrange } : {}),
    error,
  }
}
