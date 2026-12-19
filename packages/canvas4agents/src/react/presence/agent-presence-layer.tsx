// Shows what an agent does on the canvas: a glow along the canvas edges and a status pill while it
// works, and a cursor that glides to the element each tool call works on, clicks when an edit
// lands and places the artboards it creates. It also draws a placeholder where each artboard of a
// create call will land while the agent writes it, and swaps it for the artboard once it appears.
//
// The layer sits over the canvas viewport (fitted to it each frame) and draws in world px through
// `editor.camera`. Motion runs outside React: the class below owns the cursor, ring, placeholders
// and camera moves; React renders only the text.
import { useEffect, useRef, useState } from 'react'
import {
  type ActivityState,
  type AgentEvent,
  type AgentStatus,
  type Draft,
  EMPTY_ACTIVITY,
} from '../../agent/activity.js'
import type { CanvasCamera } from '../canvas/camera.js'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import type { CanvasDictionary } from '../i18n/index.js'
import { animate, DraftBox, reducedMotion } from './draft-box.js'
import {
  ARTBOARD_GAP,
  creatingLabel,
  draftName,
  FAILED_SHOW_MS,
  failureText,
  firstSlotLeft,
  fitCamera,
  presenceText,
  SWAP_SETTLE_MS,
  SWAP_WAIT_MS,
  slotCount,
  slotHeight,
  slotLefts,
  slotWidth,
} from './drafts.js'
import {
  anchorOf,
  curvePoint,
  ENTER_OFFSET,
  easeInOut,
  enqueueEvent,
  FADE_MS,
  glideBend,
  glideDuration,
  glowing,
  HIDE_AFTER_MS,
  lands,
  PAN_MAX_MS,
  type Point,
  PULSE_MS,
  panToShow,
  placesArtboard,
  type Rect,
  RING_MS,
  STILL_RING_MS,
  USER_IDLE_MS,
} from './motion.js'

/** How long a new artboard may take to reach the canvas after its event. */
const PLACE_WAIT_MS = 4000
/** An element the bridge does not find in this time is pointed at through its artboard. */
const INSPECT_TIMEOUT_MS = 800
const PLACE_MS = 420
/** Events already in the state when the layer mounts are replayed only if this recent. */
const REPLAY_MS = 2000

type View = {
  label: string
  cursor: boolean
  glow: boolean
  status: AgentStatus | undefined
  stopping: boolean
  /** What a draft makes ("a new artboard" until its input names it), while one is written. */
  creating: string | undefined
  /** Why the last draft ended without artboards, while its placeholder says so. */
  failure: string | undefined
}

const EMPTY_VIEW: View = {
  label: '',
  cursor: false,
  glow: false,
  status: undefined,
  stopping: false,
  creating: undefined,
  failure: undefined,
}

type DraftEntry = {
  draft: Draft
  boxes: DraftBox[]
  /** World px rects of the placeholders, from the last frame. */
  rects: Rect[]
  /** Once created: the artboards' ids, and when each appeared on the canvas. */
  ids?: readonly string[]
  appeared: (number | undefined)[]
  createdAt?: number
  failedAt?: number
}

type Elements = {
  layer: HTMLDivElement
  drafts: HTMLDivElement
  cursor: HTMLDivElement
  arrow: SVGSVGElement
  ripple: HTMLDivElement
  ring: HTMLDivElement
}

type Settings = {
  file: string | undefined
  agent: string
  copy: CanvasDictionary['presence']
  onOtherFile: ((file: string, artboard?: string) => void) | undefined
}

type Glide = { from: Point; to: Point; start: number; duration: number; bend: number }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const frame = (callback: () => void) =>
  typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame(callback)
    : (setTimeout(callback, 16) as unknown as number)
const cancelFrame = (id: number) =>
  typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)

/** The cursor, ring, glow, placeholders and camera moves over one editor's canvas. */
class Presence {
  #queue: AgentEvent[] = []
  #running = false
  #disposed = false
  #frame = 0
  /** Cursor position in world px, when shown. */
  #at: Point | undefined
  #glide: Glide | undefined
  #enter: number | undefined
  #hiding: ReturnType<typeof setTimeout> | undefined
  #ring: { rect: Rect; until: number } | undefined
  #pan: { total: Point; done: Point; start: number; duration: number } | undefined
  #camera = ''
  #lastEventAt = 0
  #lastUserAt = 0
  #status: AgentStatus | undefined
  /** A running turn was reported: turns are known, so the glow follows them alone. */
  #turns = false
  #submittedAt: number | undefined
  #view: View = EMPTY_VIEW
  #placing = new Set<string>()
  #observer: MutationObserver | undefined
  #offUser: (() => void) | undefined
  #drafts = new Map<string, DraftEntry>()
  /** Ids of artboards that replace a placeholder: they appear without the placing animation. */
  #drafted = new Set<string>()
  /** The camera of an empty canvas once the drafted artboards arrive (it has no world yet). */
  #draftCamera: CanvasCamera | undefined
  // What of the activity state was already handled.
  #synced = false
  #seenEvents = new Set<number>()
  #seenDrafts = new Map<string, Draft>()
  #seenStatus: AgentStatus | undefined

  constructor(
    private readonly editor: () => CanvasEditor,
    private readonly settings: () => Settings,
    private readonly elements: () => Elements | undefined,
    private readonly render: (view: View) => void,
  ) {}

  dispose() {
    for (const entry of this.#drafts.values()) for (const box of entry.boxes) box.element.remove()
    this.#drafts.clear()
    this.editor().canvasRef.current?.removeAttribute('data-c4a-drafting')
    this.#disposed = true
    cancelFrame(this.#frame)
    clearTimeout(this.#hiding)
    this.#observer?.disconnect()
    this.#offUser?.()
  }

  /** Plays what is new in the activity state since the last call. */
  sync(activity: ActivityState) {
    const first = !this.#synced
    this.#synced = true
    const { file, onOtherFile } = this.settings()
    const elsewhere = (target: string | undefined) => Boolean(file && target && target !== file)
    for (const event of activity.events) {
      if (this.#seenEvents.has(event.id)) continue
      this.#seenEvents.add(event.id)
      if (first && !(Date.now() - event.at < REPLAY_MS)) continue
      if (elsewhere(event.file)) {
        if (!first && event.phase === 'start' && event.file)
          onOtherFile?.(event.file, event.artboard)
        continue
      }
      this.receive(event)
    }
    const ids = new Set(activity.events.map((event) => event.id))
    for (const id of this.#seenEvents) if (!ids.has(id)) this.#seenEvents.delete(id)

    if (activity.status !== this.#seenStatus) {
      this.#seenStatus = activity.status
      if (!first || activity.status !== EMPTY_ACTIVITY.status) this.setStatus(activity.status)
    }

    const calls = new Set<string>()
    for (const draft of activity.drafts) {
      calls.add(draft.call)
      if (this.#seenDrafts.get(draft.call) === draft) continue
      const known = this.#seenDrafts.has(draft.call)
      this.#seenDrafts.set(draft.call, draft)
      // A draft that ended before this layer saw it is history.
      if (!known && (draft.state === 'created' || draft.state === 'failed')) continue
      if (elsewhere(draft.file)) {
        if (!known && !first && draft.file) onOtherFile?.(draft.file)
        continue
      }
      this.draft(draft)
    }
    for (const call of this.#seenDrafts.keys()) if (!calls.has(call)) this.#seenDrafts.delete(call)
  }

  receive(event: AgentEvent) {
    this.#lastEventAt = Date.now()
    this.#queue = enqueueEvent(this.#queue, event)
    if (placesArtboard(event) && event.artboard) this.#placing.add(event.artboard)
    this.#set({ glow: this.#glowing() })
    this.#loop()
    void this.#run()
  }

  /** A message was just sent: the agent is working until a newer status tells. */
  submitted(at: number) {
    this.#submittedAt = at
    this.#set({ glow: this.#glowing() })
    this.#loop()
  }

  setStatus(status: AgentStatus) {
    this.#status = status
    this.#submittedAt = undefined
    if (status.busy) this.#turns = true
    this.#set({ status, ...(status.busy ? {} : { stopping: false }) })
    this.#set({ glow: this.#glowing() })
    this.#loop()
  }

  stopping() {
    this.#set({ stopping: true })
  }

  /** A create call's input as written so far, or how it ended. */
  draft(draft: Draft) {
    const entry = this.#drafts.get(draft.call)
    const { copy, agent } = this.settings()
    this.#lastEventAt = Date.now()
    if (draft.state === 'failed') {
      if (!entry || entry.failedAt !== undefined) return
      const text = failureText(
        { ...entry.draft, ...draft, artboards: entry.draft.artboards },
        copy,
        agent,
      )
      entry.draft = { ...draft, artboards: entry.draft.artboards }
      entry.failedAt = performance.now()
      for (const box of entry.boxes) box.fail(text)
      this.#set({ failure: text })
      this.#draftsChanged()
      this.#loop()
      return
    }
    const elements = this.elements()
    if (!elements) return
    const current: DraftEntry = entry ?? { draft, boxes: [], rects: [], appeared: [] }
    current.draft = draft
    if (!entry) this.#drafts.set(draft.call, current)
    while (current.boxes.length < slotCount(draft))
      current.boxes.push(new DraftBox(elements.drafts))
    current.boxes.forEach((box, index) => {
      const artboard = draft.artboards[index]
      box.name = artboard?.name ?? (index === 0 && draft.group ? draft.group : copy.newArtboard)
      if (artboard?.html) box.html = artboard.html
      box.writing = draft.state !== 'created'
    })
    if (draft.state === 'created' && !current.ids) {
      current.ids = draft.ids ?? []
      for (const id of current.ids) this.#drafted.add(id)
      current.createdAt = performance.now()
    }
    this.#layoutDrafts()
    const label = creatingLabel(draft, copy)
    if (!entry && this.#pageMode()) {
      // Page mode shows one page: the placeholders are hidden and only the pill tells.
      this.#set({ label })
    } else if (!entry) {
      // The cursor goes to the placeholder and the camera keeps still from now on, so the
      // artboards land where their placeholders are.
      this.#pinCamera()
      this.receive({
        id: 0,
        project: draft.project,
        action: 'create',
        label,
        at: Date.now(),
        phase: 'start',
      })
    } else if (this.#view.label === creatingLabel(entry.draft, copy) && draft.state !== 'created') {
      this.#set({ label })
    }
    this.#draftsChanged()
    this.#loop()
  }

  /** The user touched the canvas: the camera stays where they put it for a moment. */
  touched() {
    this.#lastUserAt = Date.now()
  }

  #active(): DraftEntry[] {
    return [...this.#drafts.values()].filter((entry) => entry.failedAt === undefined)
  }

  #draftsChanged() {
    const writing = this.#active().find((entry) => entry.draft.state !== 'created')
    this.#set({
      creating: writing
        ? (draftName(writing.draft) ?? this.settings().copy.aNewArtboard)
        : undefined,
      glow: this.#glowing(),
    })
    this.editor().canvasRef.current?.toggleAttribute('data-c4a-drafting', this.#drafts.size > 0)
  }

  #glowing(): boolean {
    return (
      glowing(this.#status, this.#lastEventAt, Date.now(), this.#turns, this.#submittedAt) ||
      this.#active().length > 0
    )
  }

  #pageMode(): boolean {
    return Boolean(this.editor().canvasRef.current?.hasAttribute('data-page'))
  }

  /** Whether the canvas has artboards (a world, and a camera of its own). */
  #hasWorld(): boolean {
    return this.editor().artboards.length > 0
  }

  /** The canvas refits its camera when artboards are added, until the camera is pinned. */
  #pinCamera() {
    if (!this.#hasWorld() || this.#pageMode()) return
    this.editor().camera.pin()
  }

  /** The right edge of the rightmost artboard, leaving out `except`, in world px. */
  #rightmost(except: ReadonlySet<string> = new Set()): number | undefined {
    const { artboards, camera } = this.editor()
    let right: number | undefined
    for (const artboard of artboards) {
      if (except.has(artboard.id)) continue
      const rect = camera.artboardRect(artboard.id)
      if (rect) right = Math.max(right ?? -Infinity, rect.x + rect.width)
    }
    return right
  }

  /**
   * Lays the placeholders out after the artboards that are not theirs, in the canvas's row, and
   * puts them on screen. Created ones go once their artboard has appeared and had a moment to
   * load; failed ones once they said why for a while.
   */
  #layoutDrafts() {
    const viewport = this.editor().canvasRef.current
    if (!viewport || !this.#drafts.size) {
      this.#draftCamera = undefined
      return
    }
    const mode = this.editor().viewport
    const mine = new Set([...this.#drafts.values()].flatMap((entry) => entry.ids ?? []))
    let start = firstSlotLeft(this.#rightmost(mine))
    const height = slotHeight(mode)
    for (const entry of this.#drafts.values()) {
      const widths = entry.boxes.map((_, index) =>
        slotWidth(entry.draft.artboards[index]?.width, mode),
      )
      const lefts = slotLefts(start, widths)
      entry.rects = lefts.map((left, index) => ({
        x: left,
        y: 0,
        width: widths[index] ?? 0,
        height,
      }))
      const last = entry.rects.at(-1)
      if (last) start = last.x + last.width + ARTBOARD_GAP
    }
    this.#draftCamera = this.#hasWorld()
      ? undefined
      : fitCamera(viewport.clientWidth, start - ARTBOARD_GAP)
    const camera = this.#readCamera()
    const now = performance.now()
    for (const [call, entry] of this.#drafts) {
      entry.boxes.forEach((box, index) => {
        const rect = entry.rects[index]
        if (rect) {
          box.place({
            left: camera.x + rect.x * camera.zoom,
            top: camera.y + rect.y * camera.zoom,
            width: rect.width,
            height: rect.height,
            zoom: camera.zoom,
          })
        }
        if (!entry.ids || entry.createdAt === undefined) return
        const id = entry.ids[index]
        if (id && entry.appeared[index] === undefined && this.#artboard(id))
          entry.appeared[index] = now
        const appeared = entry.appeared[index]
        const settled = appeared !== undefined && now - appeared > SWAP_SETTLE_MS
        if (!id || settled || now - entry.createdAt > SWAP_WAIT_MS) void box.remove()
      })
      if (entry.failedAt !== undefined) {
        if (now - entry.failedAt <= FAILED_SHOW_MS) continue
        this.#drafts.delete(call)
        for (const box of entry.boxes) void box.remove()
        if (![...this.#drafts.values()].some((other) => other.failedAt !== undefined)) {
          this.#set({ failure: undefined })
        }
        this.#draftsChanged()
        continue
      }
      const waiting =
        entry.createdAt !== undefined &&
        now - entry.createdAt <= SWAP_WAIT_MS + SWAP_SETTLE_MS &&
        entry.boxes.some((_, index) => {
          const appeared = entry.appeared[index]
          return entry.ids?.[index] && (appeared === undefined || now - appeared <= SWAP_SETTLE_MS)
        })
      if (entry.createdAt !== undefined && !waiting) {
        this.#drafts.delete(call)
        for (const box of entry.boxes) void box.remove()
        for (const id of entry.ids ?? []) setTimeout(() => this.#drafted.delete(id), PLACE_WAIT_MS)
        this.#draftsChanged()
      }
    }
  }

  #set(patch: Partial<View>) {
    if (Object.entries(patch).every(([key, value]) => this.#view[key as keyof View] === value))
      return
    this.#view = { ...this.#view, ...patch }
    this.render(this.#view)
  }

  async #run() {
    if (this.#running) return
    this.#running = true
    try {
      for (let event = this.#queue.shift(); event && !this.#disposed; event = this.#queue.shift()) {
        await this.#step(event)
      }
    } finally {
      this.#running = false
    }
  }

  async #step(event: AgentEvent) {
    this.#set({ label: event.label })
    if (event.phase === 'start') {
      if (event.action === 'create' && !event.artboard) return this.#moveTo(this.#newArtboardSpot())
      if (!event.artboard) return
      const rect = await this.#rectOf(event.artboard, event.target?.nodeId)
      if (rect) await this.#moveTo(anchorOf(rect))
      return
    }
    if (placesArtboard(event) && event.artboard) return this.#place(event.artboard)
    if (lands(event) && event.artboard) {
      const rect = await this.#rectOf(event.artboard, event.target?.nodeId)
      if (!rect) return
      await this.#moveTo(anchorOf(rect))
      this.#click(rect)
    }
  }

  /** Shows the cursor at `point`, or glides it there; resolves when it arrives. */
  async #moveTo(point: Point) {
    const camera = this.#readCamera()
    this.#follow(point, camera)
    clearTimeout(this.#hiding)
    this.#hiding = undefined
    this.#loop()
    const still = reducedMotion()
    if (!this.#at || !this.#view.cursor) {
      this.#at = point
      this.#glide = undefined
      this.#enter = still ? undefined : performance.now()
      this.#set({ cursor: true })
      await sleep(still ? 0 : glideDuration(Math.hypot(ENTER_OFFSET.x, ENTER_OFFSET.y)))
      return
    }
    const from = this.#position(performance.now())
    const distance = Math.hypot(point.x - from.x, point.y - from.y) * camera.zoom
    if (still || distance < 1) {
      this.#glide = undefined
      this.#at = point
      return
    }
    const duration = glideDuration(distance)
    this.#glide = {
      from,
      to: point,
      start: performance.now(),
      duration,
      bend: glideBend(distance) / camera.zoom,
    }
    this.#at = point
    await sleep(duration)
  }

  /** Brings a point that is off-screen into view, unless the user is moving around. */
  #follow(point: Point, camera: CanvasCamera) {
    const viewport = this.editor().canvasRef.current
    // An empty canvas has no camera to move yet: a pan now would keep it from fitting the
    // artboards that arrive. Page mode places its page itself.
    if (
      !viewport ||
      !this.#hasWorld() ||
      this.#pageMode() ||
      Date.now() - this.#lastUserAt < USER_IDLE_MS
    ) {
      return
    }
    const screen = { x: camera.x + point.x * camera.zoom, y: camera.y + point.y * camera.zoom }
    const total = panToShow(screen, { width: viewport.clientWidth, height: viewport.clientHeight })
    if (!total) return
    if (reducedMotion()) {
      this.#panBy(total)
      return
    }
    this.#pan = {
      total,
      done: { x: 0, y: 0 },
      start: performance.now(),
      duration: Math.min(PAN_MAX_MS, glideDuration(Math.hypot(total.x, total.y))),
    }
  }

  /** Moves the view by `delta` screen px (the camera by the opposite). */
  #panBy(delta: Point) {
    if (!delta.x && !delta.y) return
    this.editor().camera.panBy(-delta.x, -delta.y)
  }

  #click(rect: Rect) {
    const elements = this.elements()
    const still = reducedMotion()
    this.#ring = { rect, until: performance.now() + (still ? STILL_RING_MS : RING_MS) }
    if (elements && !still) {
      animate(
        elements.arrow,
        [
          { transform: 'scale(1)' },
          { transform: 'scale(0.8)', offset: 0.35 },
          { transform: 'scale(1)' },
        ],
        { duration: PULSE_MS, easing: 'ease-out' },
      )
      animate(
        elements.ripple,
        [
          { opacity: 0.7, transform: 'translate(-50%, -50%) scale(0.2)' },
          { opacity: 0, transform: 'translate(-50%, -50%) scale(1)' },
        ],
        { duration: PULSE_MS, easing: 'ease-out' },
      )
      animate(
        elements.ring,
        [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }],
        { duration: RING_MS, easing: 'ease-out' },
      )
    } else if (elements) {
      animate(elements.ring, [{ opacity: 1 }, { opacity: 1 }], { duration: STILL_RING_MS })
    }
    this.#loop()
  }

  /** A new artboard fades and scales in from the cursor, which then points at it. */
  async #place(id: string) {
    this.#watchPlacements()
    const until = Date.now() + PLACE_WAIT_MS
    let element = this.#artboard(id)
    while (!element && Date.now() < until && !this.#disposed) {
      await sleep(50)
      element = this.#artboard(id)
    }
    if (!element) return
    if (this.#placing.delete(id) && !this.#drafted.has(id)) this.#animatePlacement(id, element)
    const rect = await this.#rectOf(id)
    if (!rect) return
    // Over a placeholder the cursor stays near the top, where it was, so the view does not move
    // down a tall page.
    const top = this.#drafted.has(id) ? { ...rect, height: Math.min(rect.height, 480) } : rect
    await this.#moveTo(anchorOf(top))
    this.#click(rect)
  }

  /** Catches a placed artboard as it is added, before it is painted. */
  #watchPlacements() {
    const viewport = this.editor().canvasRef.current
    if (this.#observer || !viewport || typeof MutationObserver !== 'function') return
    this.#observer = new MutationObserver(() => {
      for (const id of this.#placing) {
        const element = this.#artboard(id)
        if (element && this.#placing.delete(id) && !this.#drafted.has(id)) {
          this.#animatePlacement(id, element)
        }
      }
    })
    this.#observer.observe(viewport, { childList: true, subtree: true })
  }

  #animatePlacement(id: string, element: HTMLElement) {
    const rect = this.editor().camera.artboardRect(id)
    if (reducedMotion() || !rect) return
    const from = this.#position(performance.now())
    const origin = `${from.x - rect.x}px ${Math.max(0, from.y - rect.y)}px`
    animate(
      element,
      [
        { opacity: 0, transform: 'scale(0.9)', transformOrigin: origin },
        { opacity: 1, transform: 'scale(1)', transformOrigin: origin },
      ],
      { duration: PLACE_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' },
    )
  }

  #artboard(id: string): HTMLElement | undefined {
    const viewport = this.editor().canvasRef.current
    return [...(viewport?.querySelectorAll<HTMLElement>('.c4a-artboard') ?? [])].find(
      (element) => element.dataset.artboardId === id,
    )
  }

  /** An artboard, or an element in it (a path id from `describe`), in world px. */
  async #rectOf(artboardId: string, nodeId?: string): Promise<Rect | undefined> {
    const editor = this.editor()
    const box = editor.camera.artboardRect(artboardId)
    if (!box || !nodeId) return box
    const result = await Promise.race([
      editor.send(artboardId, { type: 'inspect', path: nodeId }).catch(() => undefined),
      sleep(INSPECT_TIMEOUT_MS).then(() => undefined),
    ])
    const rect = result?.ok ? result.node?.rect : undefined
    if (!rect || rect.width <= 0 || rect.height <= 0) return box
    return { x: box.x + rect.x, y: box.y + rect.y, width: rect.width, height: rect.height }
  }

  /** Right of the rightmost artboard, where new ones go; the middle of the view on an empty canvas. */
  #newArtboardSpot(): Point {
    const drafts = this.#active()
    const rect = (drafts.find((entry) => entry.draft.state !== 'created') ?? drafts.at(-1))
      ?.rects[0]
    if (rect) return anchorOf({ ...rect, height: Math.min(rect.height, 480) })
    const right = this.#rightmost()
    if (right !== undefined) return { x: right + 96, y: 160 }
    const viewport = this.editor().canvasRef.current
    const camera = this.#readCamera()
    return {
      x: ((viewport?.clientWidth ?? 0) / 2 - camera.x) / camera.zoom,
      y: ((viewport?.clientHeight ?? 0) / 2 - camera.y) / camera.zoom,
    }
  }

  #readCamera(): CanvasCamera {
    const camera = this.editor().camera.get()
    if (!this.#hasWorld() && this.#draftCamera) return this.#draftCamera
    return camera ?? this.#draftCamera ?? { x: 0, y: 0, zoom: 1 }
  }

  #position(now: number): Point {
    const glide = this.#glide
    if (!glide) return this.#at ?? { x: 0, y: 0 }
    const t = (now - glide.start) / glide.duration
    if (t >= 1) {
      this.#glide = undefined
      return glide.to
    }
    return curvePoint(glide.from, glide.to, easeInOut(t), glide.bend)
  }

  #loop() {
    if (!this.#frame && !this.#disposed) this.#frame = frame(() => this.#tick())
  }

  #tick() {
    this.#frame = 0
    if (this.#disposed) return
    const elements = this.elements()
    const viewport = this.editor().canvasRef.current
    if (!elements || !viewport) {
      this.#loop()
      return
    }
    this.#listenForUser(viewport)
    const now = performance.now()
    this.#fitLayer(elements.layer, viewport)
    elements.drafts.hidden = this.#pageMode()

    if (this.#pan) {
      const pan = this.#pan
      const t = Math.min(1, (now - pan.start) / pan.duration)
      const want = { x: pan.total.x * easeInOut(t), y: pan.total.y * easeInOut(t) }
      this.#panBy({ x: want.x - pan.done.x, y: want.y - pan.done.y })
      pan.done = want
      if (t >= 1) this.#pan = undefined
    }
    this.#layoutDrafts()
    const camera = this.#readCamera()
    const key = `${camera.x},${camera.y},${camera.zoom}`
    if (this.#camera && key !== this.#camera && !this.#pan) this.touched()
    this.#camera = key

    if (this.#view.cursor && this.#at) {
      const at = this.#position(now)
      let x = camera.x + at.x * camera.zoom
      let y = camera.y + at.y * camera.zoom
      if (this.#enter !== undefined) {
        const duration = glideDuration(Math.hypot(ENTER_OFFSET.x, ENTER_OFFSET.y))
        const t = Math.min(1, (now - this.#enter) / duration)
        const rest = 1 - easeInOut(t)
        x += ENTER_OFFSET.x * rest
        y += ENTER_OFFSET.y * rest
        if (t >= 1) this.#enter = undefined
      }
      // The arrow's tip sits 1 px into its box (room for the stroke).
      elements.cursor.style.transform = `translate3d(${x - 1}px, ${y - 1}px, 0)`
    }

    if (this.#ring && now > this.#ring.until) this.#ring = undefined
    elements.ring.hidden = !this.#ring
    if (this.#ring) {
      const { rect } = this.#ring
      const style = elements.ring.style
      style.left = `${camera.x + rect.x * camera.zoom - 4}px`
      style.top = `${camera.y + rect.y * camera.zoom - 4}px`
      style.width = `${rect.width * camera.zoom + 8}px`
      style.height = `${rect.height * camera.zoom + 8}px`
    }

    const idle = !this.#running && !this.#queue.length && !this.#glide
    const drafting = this.#active().some((entry) => entry.draft.state !== 'created')
    if (
      this.#view.cursor &&
      idle &&
      !drafting &&
      !this.#hiding &&
      Date.now() - this.#lastEventAt > HIDE_AFTER_MS
    ) {
      this.#set({ cursor: false })
      this.#hiding = setTimeout(() => {
        this.#hiding = undefined
        if (!this.#view.cursor) this.#at = undefined
      }, FADE_MS)
    }
    const glow = this.#glowing()
    this.#set({ glow })

    const moving = Boolean(this.#glide || this.#pan || this.#ring || this.#enter !== undefined)
    if (glow || moving || this.#view.cursor || this.#hiding || !idle || this.#drafts.size) {
      this.#loop()
    }
  }

  /** Puts the layer exactly over the canvas viewport (side panels may sit beside it). */
  #fitLayer(layer: HTMLDivElement, viewport: HTMLElement) {
    const parent = layer.offsetParent?.getBoundingClientRect()
    if (!parent) return
    const box = viewport.getBoundingClientRect()
    const style = layer.style
    const left = `${box.left - parent.left}px`
    const top = `${box.top - parent.top}px`
    if (style.left !== left) style.left = left
    if (style.top !== top) style.top = top
    if (style.width !== `${box.width}px`) style.width = `${box.width}px`
    if (style.height !== `${box.height}px`) style.height = `${box.height}px`
  }

  #listenForUser(viewport: HTMLElement) {
    if (this.#offUser) return
    const touched = (event: Event) => {
      if (event.isTrusted) this.touched()
    }
    const types = ['pointerdown', 'wheel', 'keydown'] as const
    for (const type of types) {
      viewport.addEventListener(type, touched, { capture: true, passive: true })
    }
    this.#offUser = () => {
      for (const type of types) viewport.removeEventListener(type, touched, { capture: true })
    }
  }
}

function Sparkles({ size }: { size: number }) {
  return (
    <svg aria-hidden="true" fill="currentColor" height={size} viewBox="0 0 16 16" width={size}>
      <path d="M6.5 1.5l1.2 3.6 3.6 1.2-3.6 1.2-1.2 3.6-1.2-3.6L1.7 6.3l3.6-1.2z" />
      <path d="M12 9l.7 1.8 1.8.7-1.8.7L12 14l-.7-1.8-1.8-.7 1.8-.7z" />
    </svg>
  )
}

export type AgentPresenceLayerProps = {
  editor: CanvasEditor
  /** What the agent does, from `useActivityStream` or `useActivityState`. */
  activity: ActivityState
  /**
   * Slug of the file the editor shows: events and drafts of another file are not drawn here.
   * Absent: every event is drawn.
   */
  file?: string
  /**
   * A tool call started on another file (`file` set): the host can open it to follow the agent.
   * Also called once for artboards the agent starts writing there.
   */
  onOtherFile?: (file: string, artboard?: string) => void
  /** Stops the agent's turn; the pill shows Stop while `activity.status.canStop`. */
  onStop?: () => void
  /** When the user last sent the agent a message (ms since the epoch): glows until a status. */
  submittedAt?: number
  /** The pill's name for the agent. Default "Agent". */
  agentName?: string
  className?: string
}

/**
 * The agent's presence over an editor's canvas: a cursor that glides to the element each tool
 * call works on and clicks when an edit lands, a status pill with Stop, a glow while the agent's
 * turn runs, and placeholders with a live preview for artboards it is still writing.
 *
 * Render it next to `ArtboardCanvas`, inside the same positioned container (it fits itself over
 * the canvas viewport and never takes the pointer, except Stop).
 *
 * ```tsx
 * <div style={{ position: 'relative' }}>
 *   <ArtboardCanvas editor={editor} />
 *   <AgentPresenceLayer activity={activity} editor={editor} file={file} onStop={stop} />
 * </div>
 * ```
 */
export function AgentPresenceLayer({
  editor,
  activity,
  file,
  onOtherFile,
  onStop,
  submittedAt,
  agentName = 'Agent',
  className,
}: AgentPresenceLayerProps) {
  const layer = useRef<HTMLDivElement>(null)
  const drafts = useRef<HTMLDivElement>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const arrow = useRef<SVGSVGElement>(null)
  const ripple = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const editorRef = useRef(editor)
  editorRef.current = editor
  const copy = editor.copy.presence
  const settings = useRef<Settings>({ file, agent: agentName, copy, onOtherFile })
  settings.current = { file, agent: agentName, copy, onOtherFile }
  const [presence, setPresence] = useState<Presence>()
  const [view, setView] = useState<View>(EMPTY_VIEW)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new file starts a new presence.
  useEffect(() => {
    const instance = new Presence(
      () => editorRef.current,
      () => settings.current,
      () =>
        layer.current &&
        drafts.current &&
        cursor.current &&
        arrow.current &&
        ripple.current &&
        ring.current
          ? {
              layer: layer.current,
              drafts: drafts.current,
              cursor: cursor.current,
              arrow: arrow.current,
              ripple: ripple.current,
              ring: ring.current,
            }
          : undefined,
      setView,
    )
    setPresence(instance)
    return () => {
      instance.dispose()
      setView(EMPTY_VIEW)
    }
  }, [file])

  useEffect(() => {
    presence?.sync(activity)
  }, [presence, activity])

  useEffect(() => {
    if (presence && submittedAt !== undefined) presence.submitted(submittedAt)
  }, [presence, submittedAt])

  // Selecting or hovering in an artboard counts as touching the canvas.
  const { hover, selection } = editor
  useEffect(() => {
    if (hover || selection) presence?.touched()
  }, [presence, hover, selection])

  const working = view.glow
  const pill = view.stopping
    ? presenceText(copy.stopping, { agent: agentName })
    : view.creating
      ? presenceText(copy.creating, { agent: agentName, item: view.creating })
      : presenceText(copy.working, { agent: agentName })
  const live = view.failure
    ? view.failure
    : working && view.creating
      ? pill
      : working && view.label
        ? presenceText(copy.live, { agent: agentName, label: view.label })
        : ''
  return (
    <div className={['c4a-root c4a-presence', className].filter(Boolean).join(' ')} ref={layer}>
      <div className="c4a-presence-drafts" ref={drafts} />
      <div className="c4a-presence-glow" data-on={working || undefined} />
      <div className="c4a-presence-ring" hidden ref={ring} />
      <div className="c4a-presence-cursor" data-visible={view.cursor || undefined} ref={cursor}>
        <div className="c4a-presence-ripple" ref={ripple} />
        <svg
          aria-hidden="true"
          className="c4a-presence-arrow"
          height="20"
          ref={arrow}
          viewBox="-1 -1 18 20"
          width="18"
        >
          <path d="M0 0l16 6.5-7 2-3 7z" strokeLinejoin="round" strokeWidth="1.25" />
        </svg>
        {view.label ? (
          <div className="c4a-presence-label">
            <Sparkles size={11} />
            <span>{view.label}</span>
          </div>
        ) : null}
      </div>
      <div className="c4a-presence-pill" data-on={working || undefined}>
        <span className="c4a-presence-pill-icon">
          <Sparkles size={14} />
        </span>
        <span className="c4a-presence-pill-text">
          <strong>{pill}</strong>
          {view.label && !view.stopping && !view.creating ? (
            <span className="c4a-presence-pill-detail">{view.label}</span>
          ) : null}
        </span>
        {onStop && view.status?.canStop ? (
          <button
            className="c4a-presence-stop"
            disabled={view.stopping}
            onClick={() => {
              presence?.stopping()
              onStop()
            }}
            title={copy.stopTitle}
            type="button"
          >
            {copy.stop}
          </button>
        ) : null}
      </div>
      <div aria-live="polite" className="c4a-presence-live" role="status">
        {live}
      </div>
    </div>
  )
}
