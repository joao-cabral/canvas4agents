// The MCP App's inline card in a chat: a piece of the canvas. Every artboard of the file at one
// scale on the Studio's dotted ground, in a row that scrolls sideways, with the Studio's chrome as
// floating pills: the file (and its other files), "Open", and what the agent did last. A click on
// an artboard opens the Studio on it.
import { ArtboardChannel, type ArtboardChannelEvent, createArtboardSrcDoc } from 'canvas4agents'
import {
  ChevronDownIcon,
  CommentIcon,
  ExpandIcon,
  MenuItem,
  Popover,
  usePopover,
} from 'canvas4agents/react'
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { StudioApi, StudioArtboard, StudioProject } from '../api.js'
import { cardLayout } from './card-layout.js'

/** What a click opens: the file, and the artboard clicked. */
export type CardTarget = { file: string; artboard?: string }

export type CanvasCardProps = {
  api: StudioApi
  /** The project shown (its key); default the first the state lists. */
  project?: string
  /** The file shown first (its slug); default the project's own. */
  file?: string
  /** Opens the Studio (call it in the click: a host grants full screen only then). */
  onOpen: (target: CardTarget) => void
  /** Why the Studio did not open (shown in the status pill). */
  error?: string
  /** How often the file is read, in ms, while the agent is idle. Default 5000 (2000 when busy). */
  pollInterval?: number
}

/** The card's height in CSS px: a wide chat, and a narrow one (under 480 px). */
export const CARD_HEIGHT = 280
export const CARD_HEIGHT_NARROW = 260
const NARROW = 480
const BUSY_POLL = 2000

/** "just now", "2 min ago", "3 h ago", "4 d ago". */
export function timeAgo(at: number, now: number): string {
  const seconds = Math.max(0, (now - at) / 1000)
  if (seconds < 45) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  return `${Math.round(hours / 24)} d ago`
}

/** The artboard changed last (else the last one made): the row starts there. */
export function latestArtboard(artboards: readonly StudioArtboard[]): StudioArtboard | undefined {
  let latest: StudioArtboard | undefined
  for (const artboard of artboards) {
    const at = artboard.updatedAt ?? artboard.createdAt
    if (!latest || at >= (latest.updatedAt ?? latest.createdAt)) latest = artboard
  }
  return latest
}

/** The status pill's text: the agent at work, else the last change. Exported for tests. */
export function cardStatus(
  project: Pick<StudioProject, 'artboards' | 'agent'>,
  now: number,
  narrow: boolean,
): { text: string; agent: boolean; busy: boolean } | undefined {
  if (project.agent?.busy) {
    const writing = project.agent.writing
    return {
      text: writing
        ? narrow
          ? `Writing ${writing}…`
          : `Agent is writing ${writing}…`
        : narrow
          ? 'Working…'
          : 'Agent is working…',
      agent: true,
      busy: true,
    }
  }
  const latest = latestArtboard(project.artboards)
  if (!latest?.updatedAt) return undefined
  const agent = latest.editedBy === 'agent'
  const what = narrow ? latest.name : `${agent ? 'Agent edited' : 'Edited'} ${latest.name}`
  return { text: `${what} · ${timeAgo(latest.updatedAt, now)}`, agent, busy: false }
}

export function CanvasCard({
  api,
  project: projectKey,
  file: firstFile,
  onOpen,
  error,
  pollInterval = 5000,
}: CanvasCardProps) {
  const [project, setProject] = useState<StudioProject | null>()
  const [failed, setFailed] = useState<string>()
  const [fileSlug, setFileSlug] = useState(firstFile)
  const [pages, setPages] = useState<Record<string, { html: string; version: string }>>({})
  const [heights, setHeights] = useState<Record<string, number>>({})
  // Artboards near the visible part of the row: only they load (a file of 40 stays light).
  const [near, setNear] = useState<ReadonlySet<string> | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const card = useRef<HTMLElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [edges, setEdges] = useState({ start: true, end: true })
  const fileKey = project?.file.key ?? ''

  // The project's state, again and again: faster while the agent works.
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const nearRef = useRef(near)
  nearRef.current = near
  const [readTick, setReadTick] = useState(0)
  useEffect(() => {
    void readTick
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      let wait = pollInterval
      try {
        const state = await api.state(
          projectKey ?? null,
          fileSlug ?? null,
          projectKey ? { only: true } : undefined,
        )
        if (!live) return
        const found =
          state.projects.find((entry) => entry.key === projectKey) ?? state.projects[0] ?? null
        setProject(found)
        setFailed(undefined)
        if (found?.agent?.busy) wait = Math.min(wait, BUSY_POLL)
        for (const artboard of found?.artboards ?? []) {
          const wanted = nearRef.current === null || nearRef.current.has(artboard.id)
          if (!wanted || pagesRef.current[artboard.id]?.version === artboard.version) continue
          const page = await api.readArtboard(found?.file.key ?? '', artboard.id)
          if (!live) return
          if (page) setPages((current) => ({ ...current, [artboard.id]: page }))
        }
      } catch (cause) {
        if (live) setFailed(cause instanceof Error ? cause.message : String(cause))
      }
      if (live) timer = setTimeout(() => void read(), wait)
    }
    void read()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [api, projectKey, fileSlug, pollInterval, readTick])

  // "2 min ago" moves on.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  useLayoutEffect(() => {
    const element = card.current
    if (!element) return
    const measure = () => setWidth(element.clientWidth)
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const narrow = width > 0 && width < NARROW
  const height = narrow ? CARD_HEIGHT_NARROW : CARD_HEIGHT
  const artboards = project?.artboards ?? []
  const latest = latestArtboard(artboards)
  const layout = useMemo(
    () =>
      cardLayout(
        artboards.map((artboard) => ({
          id: artboard.id,
          width: artboard.width ?? 1280,
          ...(heights[artboard.id] ? { height: heights[artboard.id] } : {}),
          ...(artboard.row ? { row: artboard.row } : {}),
          ...(artboard.column ? { column: artboard.column } : {}),
        })),
        { width: width || 600, height, ...(latest ? { focus: latest.id } : {}) },
      ),
    [artboards, heights, width, height, latest],
  )

  // The row starts at the artboard edited last, once per file (not while the person scrolls).
  const startedAt = useRef<string>('')
  useLayoutEffect(() => {
    const element = world.current
    if (!element || !width || !layout.items.length) return
    const key = `${fileKey}:${latest?.id ?? ''}`
    if (startedAt.current === key) return
    startedAt.current = key
    element.scrollLeft = layout.scrollLeft
  }, [fileKey, latest?.id, layout, width])

  const onScroll = useCallback(() => {
    const element = world.current
    if (!element) return
    const start = element.scrollLeft <= 1
    const end = element.scrollLeft + element.clientWidth >= element.scrollWidth - 1
    setEdges((current) =>
      current.start === start && current.end === end ? current : { start, end },
    )
  }, [])
  const itemCount = layout.items.length
  useEffect(() => {
    // Again when the row or the card changes size.
    void itemCount
    void width
    onScroll()
  }, [onScroll, itemCount, width])

  // Artboards near the view load; the others wait (no observer: all load).
  useEffect(() => {
    // Again for a new row (another file, artboards added).
    void itemCount
    void fileKey
    const root = world.current
    if (!root || typeof IntersectionObserver !== 'function') return
    const seen = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        let grew = false
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.artboard
          if (entry.isIntersecting && id && !seen.has(id)) {
            seen.add(id)
            grew = true
          }
        }
        if (grew) {
          setNear(new Set(seen))
          setReadTick((count) => count + 1)
        }
      },
      { root, rootMargin: '0px 480px' },
    )
    for (const element of root.querySelectorAll('[data-artboard]')) observer.observe(element)
    setNear((current) => current ?? new Set())
    return () => observer.disconnect()
  }, [itemCount, fileKey])

  // Drag to pan the row (a click that moved is not a click).
  const drag = useRef<{ x: number; left: number; moved: boolean; id: number } | undefined>(
    undefined,
  )
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !world.current) return
    drag.current = {
      x: event.clientX,
      left: world.current.scrollLeft,
      moved: false,
      id: event.pointerId,
    }
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current
    const element = world.current
    if (!state || !element || state.id !== event.pointerId) return
    const dx = event.clientX - state.x
    if (!state.moved && Math.abs(dx) < 4) return
    if (!state.moved) element.setPointerCapture?.(event.pointerId)
    state.moved = true
    element.scrollLeft = state.left - dx
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    world.current?.releasePointerCapture?.(event.pointerId)
    // Cleared after the click it would cancel.
    setTimeout(() => {
      drag.current = undefined
    })
  }

  const fileMenu = usePopover()
  const files = project?.files ?? []
  const fileName = project?.file.name ?? 'canvas4agents'
  const count = artboards.length
  const countText = `${count} artboard${count === 1 ? '' : 's'}`
  const status = project ? cardStatus(project, now, narrow) : undefined
  const open = (artboard?: string) => {
    if (drag.current?.moved) return
    onOpen({ file: project?.file.slug ?? fileSlug ?? '', ...(artboard ? { artboard } : {}) })
  }
  const byId = new Map(artboards.map((artboard) => [artboard.id, artboard]))
  const empty =
    project === undefined && !failed
      ? 'Reading the file…'
      : failed
        ? `Could not read the file: ${failed}`
        : !count
          ? 'No artboards yet'
          : undefined

  return (
    <section
      aria-label={`${fileName}: ${count} artboard${count === 1 ? '' : 's'}`}
      className="c4a-root c4a-card"
      data-more-rows={layout.moreRows || undefined}
      data-narrow={narrow || undefined}
      ref={card}
      style={{ height }}
    >
      <div
        className="c4a-card-world"
        onPointerCancel={onPointerUp}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        data-scrolls={layout.contentWidth > (width || 600) + 1 || undefined}
        onScroll={onScroll}
        ref={world}
      >
        <div className="c4a-card-row" style={{ width: layout.contentWidth, height }}>
          {layout.items.map((item) => {
            const artboard = byId.get(item.id)
            if (!artboard) return null
            const page = pages[item.id]
            return (
              <button
                aria-label={`Open ${artboard.name} in the Studio`}
                className="c4a-card-board"
                data-artboard={item.id}
                data-cropped={item.cropped || undefined}
                data-latest={item.id === latest?.id || undefined}
                key={item.id}
                onClick={() => open(item.id)}
                onFocus={(event) =>
                  event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
                }
                style={{ left: item.x, top: item.y, width: item.width, height: item.height }}
                title={`${artboard.name} · ${artboard.width ?? 1280} px`}
                type="button"
              >
                <span className="c4a-card-name">
                  <span className="c4a-card-name-text">{artboard.name}</span>
                  <span className="c4a-card-width">{artboard.width ?? 1280}</span>
                </span>
                <span className="c4a-card-page">
                  {page ? (
                    <CardPage
                      height={heights[item.id] ?? Math.round(item.height / item.scale)}
                      html={page.html}
                      onHeight={(value) =>
                        setHeights((current) =>
                          current[item.id] === value ? current : { ...current, [item.id]: value },
                        )
                      }
                      scale={item.scale}
                      title={artboard.name}
                      width={artboard.width ?? 1280}
                    />
                  ) : null}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      {edges.start ? null : <div aria-hidden="true" className="c4a-card-edge" data-side="start" />}
      {edges.end ? null : <div aria-hidden="true" className="c4a-card-edge" data-side="end" />}
      {empty ? <p className="c4a-card-empty">{empty}</p> : null}

      <div className="c4a-card-pill" data-place="top-start">
        {files.length > 1 ? (
          <>
            <button
              aria-expanded={fileMenu.open}
              aria-haspopup="menu"
              className="c4a-card-seg c4a-card-file"
              onClick={() => fileMenu.setOpen(!fileMenu.open)}
              ref={fileMenu.anchor}
              type="button"
            >
              <span className="c4a-card-file-name">{fileName}</span>
              <ChevronDownIcon size={12} />
            </button>
            <Popover
              align="start"
              anchor={fileMenu.anchor}
              label="Files"
              onOpenChange={fileMenu.setOpen}
              open={fileMenu.open}
              role="menu"
            >
              {files.map((file) => (
                <MenuItem
                  checked={file.slug === project?.file.slug}
                  key={file.key}
                  onSelect={() => {
                    fileMenu.setOpen(false)
                    setFileSlug(file.slug)
                    setPages({})
                    setHeights({})
                  }}
                  shortcut={String(file.count)}
                >
                  {file.name}
                </MenuItem>
              ))}
            </Popover>
          </>
        ) : (
          <span className="c4a-card-seg c4a-card-file">
            <span className="c4a-card-file-name">{fileName}</span>
          </span>
        )}
        {project ? (
          <>
            <span aria-hidden="true" className="c4a-card-sep" />
            <span className="c4a-card-seg c4a-card-muted">{countText}</span>
          </>
        ) : null}
      </div>

      <button
        className="c4a-card-pill c4a-card-open"
        data-place="top-end"
        onClick={() => open()}
        type="button"
      >
        <ExpandIcon size={14} />
        Open
      </button>

      {layout.moreRows ? (
        <button
          className="c4a-card-pill c4a-card-more"
          data-place="bottom-end"
          onClick={() => open()}
          title="Open the Studio to see every row"
          type="button"
        >
          {`+${layout.moreRows} row${layout.moreRows === 1 ? '' : 's'}`}
        </button>
      ) : null}

      {error || status || project?.openComments ? (
        <div aria-live="polite" className="c4a-card-pill" data-place="bottom-start">
          {error ? (
            <span className="c4a-card-seg c4a-card-error">{error}</span>
          ) : status ? (
            <span
              className="c4a-card-seg c4a-card-status"
              data-agent={status.agent || undefined}
              data-busy={status.busy || undefined}
            >
              <span aria-hidden="true" className="c4a-card-dot" />
              {status.text}
            </span>
          ) : null}
          {!error && project?.openComments ? (
            <>
              {status ? <span aria-hidden="true" className="c4a-card-sep" /> : null}
              <span
                className="c4a-card-seg c4a-card-muted"
                title={`${project.openComments} open comment${project.openComments === 1 ? '' : 's'}`}
              >
                <CommentIcon size={13} />
                {project.openComments}
                <span className="c4a-card-hidden">
                  {` open comment${project.openComments === 1 ? '' : 's'}`}
                </span>
              </span>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

/**
 * A page drawn at its width in an artboard frame (the canvas's sandbox and bridge), scaled to the
 * card. The bridge says how tall the page is; nothing in it takes the pointer.
 */
function CardPage({
  title,
  html,
  width,
  height,
  scale,
  onHeight,
}: {
  title: string
  html: string
  width: number
  height: number
  scale: number
  onHeight: (height: number) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const srcDoc = useMemo(
    () => createArtboardSrcDoc(html, { origin: window.location.origin, mode: 'canvas' }),
    [html],
  )
  const told = useRef(onHeight)
  told.current = onHeight
  useEffect(() => {
    // A new page (the agent edited it): a new channel for its bridge.
    void srcDoc
    const element = frame.current
    if (!element) return
    const channel = new ArtboardChannel(element, {
      onEvent: (event: ArtboardChannelEvent) => {
        if ((event.type === 'ready' || event.type === 'size') && event.height > 0) {
          told.current(Math.ceil(event.height))
        }
      },
    })
    return () => channel.dispose()
  }, [srcDoc])
  return (
    <iframe
      aria-hidden="true"
      className="c4a-card-frame"
      ref={frame}
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      style={{ width, height, transform: `scale(${scale})` }}
      tabIndex={-1}
      title={title}
    />
  )
}
