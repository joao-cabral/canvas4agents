import {
  type CSSProperties,
  memo,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { Platform } from '../../agent/screens.js'
import type { ArtboardChannelEvent } from '../../channel.js'
import type { ArtboardRect } from '../../protocol.js'
import { type ResizeHandle, resizeCursor } from '../../resize.js'
import { type ArtboardBridgeConfig, createArtboardSrcDoc } from '../../srcdoc.js'
import { CommentPin } from '../comments/comments.js'
import { GripIcon } from '../icons.js'
import type { CanvasViewport } from '../types.js'
import { type ArtboardSender, useArtboardChannel } from '../use-artboard-channel.js'
import { ArtboardCaption } from './artboard-caption.js'
import { DeviceBody, DeviceCamera, deviceTop, pageRadius } from './device.js'
import { type LocalArea, useCanvasMotion, useKeepInside, useVisibleArea } from './keep-inside.js'
import { viewHeight } from './viewport.js'

/**
 * The page runs and the bridge works, but without `allow-same-origin` the origin is opaque and the
 * CSP of the srcdoc blocks the network. Never add `allow-same-origin`.
 */
const ARTBOARD_SANDBOX = 'allow-scripts'

/** What the editor keeps per live artboard: its channel and its iframe. */
export type ArtboardHandle = {
  channel: ArtboardSender
  frame: RefObject<HTMLIFrameElement | null>
}

/** An outline over the page (selection or hover), in page px. */
export type ArtboardOutline = {
  rect: ArtboardRect
  label: string
  /** Thicker outline: comment-mode hover, the target of the next click. */
  emphasis?: boolean
}

/** Pin of an open comment, at the top right corner of the commented element. */
export type ArtboardCommentPin = {
  id: string
  authorName: string | null
  authorAvatarUrl?: string | null | undefined
  withAssistant: boolean
  label: string
  rect: ArtboardRect
  active: boolean
  pending?: boolean
}

/** Where the dragged element would land (a line between siblings or the receiving box) and guides. */
export type ArtboardDrop = {
  rect: ArtboardRect | null
  kind: 'line' | 'box'
  guides: ArtboardRect[]
}

/** Image of a sleeping artboard (`thumbnail` command); covers `pageHeight` px from the top. */
export type ArtboardStill = { url: string; pageHeight: number }

/** Bridge options a frame passes through (`origin` and `mode` come from the frame). */
export type ArtboardFrameBridge = Omit<ArtboardBridgeConfig, 'origin' | 'mode' | 'viewportHeight'>

const PIN_SPACE = 34
const BUBBLE_SPACE = 44
const TALL_SELECTION = 240
const HANDLE = 7
/** How long the pointer stays on the name for its tooltip to have shown (`tooltips.ts`). */
const NAME_REST_MS = 500
const RESIZE_HANDLES = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
] as const satisfies readonly ResizeHandle[]

export type ArtboardFrameProps = {
  /** Artboard id: bridge events reach `onEvent` with it. */
  id: string
  /** Shown above the artboard and as the iframe title. */
  name: string
  /** Accessible title of the iframe (default: the name). */
  title?: string
  /** HTML for the iframe. Changes only when the page must reload. */
  frameHtml: string
  /** Changing it reloads the page (the iframe remounts), even with the same HTML. */
  frameKey: number
  viewport: CanvasViewport
  width: number
  height: number
  /** Left position in world px (the frame is absolutely positioned when set). */
  left?: number
  /** Top position in world px, with `left`; default 0. */
  top?: number
  /** Scale of the world around it (canvas zoom); 1 outside a canvas. */
  zoom?: number
  /** The chosen artboard: a focus ring on the frame. */
  selected?: boolean
  selection?: ArtboardOutline
  hover?: ArtboardOutline
  onEvent: (artboardId: string, event: ArtboardChannelEvent) => void
  register: (artboardId: string, handle: ArtboardHandle | undefined) => void
  drop?: ArtboardDrop
  /** Toolbar of the selected element (the selection bubble), above it. */
  selectionBar?: ReactNode
  pins?: ArtboardCommentPin[]
  onPin?: (commentId: string) => void
  /** App drawing over the page, in page px. */
  overlay?: ReactNode
  /** Dragging a selection handle resizes. Absent = handles are only drawn. */
  onResizeStart?: (event: ReactPointerEvent<HTMLSpanElement>, handle: ResizeHandle) => void
  /** Double click on a handle: fit to content on its axis. */
  onResizeFit?: (handle: ResizeHandle) => void
  /** The pointer entered (`true`) or left (`false`) a resize handle. */
  onHandleHover?: (hovering: boolean) => void
  /** Extra bridge options (kinds, CSP, base CSS, attribute prefix…); keep it stable. */
  bridge?: ArtboardFrameBridge
  /**
   * `false` = no iframe and no bridge: the page shows as `still` (or blank without one) at the same
   * size, with outlines and pins on top. Commands for this id answer `not_ready` until it is live.
   */
  live?: boolean
  still?: ArtboardStill
  /** A larger image of the same page, shown over `still` as large as the artboard is on screen. */
  sharp?: ArtboardStill
  /** Live only to have its still drawn: the one it has stays over the page. */
  drawing?: boolean
  /** The page's background, shown while there is neither the page nor a still. Default white. */
  backdrop?: string
  /** Click (or Enter) on the still: the host wakes the artboard. */
  onWake?: () => void
  /** Header above the frame (name and actions). Default true. */
  header?: boolean
  /** Click on the name. */
  onSelectArtboard?: (artboardId: string) => void
  /** Double click on the name. */
  onFocusArtboard?: (artboardId: string) => void
  /** A press on the name, where a drag of the artboard starts. Absent: the name only clicks. */
  onNamePointerDown?: (event: ReactPointerEvent<HTMLButtonElement>, artboardId: string) => void
  /** The pointer left the name after resting on it long enough for its tooltip to show. */
  onNameRest?: () => void
  /** The artboard is being dragged elsewhere: it shows dimmed. */
  moving?: boolean
  /** Header buttons, shown on hover, focus or when selected. */
  actions?: ReactNode
  /** Hint on the name button. */
  nameHint?: string
  /** A short tag after the name (the current design of some proposals). */
  tag?: string
  /** The platform it is drawn for, an outlined tag after the name. */
  platform?: string
  /** Draws the device of this platform around the page, with `deviceTitle` in its bar. */
  device?: Platform
  deviceTitle?: string
  /** A dot before the name: it is behind another version of its screen (the text is its hint). */
  behind?: string
  /** Shown under the name, two lines at most. */
  caption?: string
  /** Edits the caption (a double click on it). Absent: it only shows. */
  onCaption?: (artboardId: string, caption: string) => void
  /** Hint and accessible label of the caption's editing. */
  captionHint?: string
  /** Accessible label of the still's wake button (default: the name). */
  wakeLabel?: string
}

/**
 * One artboard: the page in its isolated iframe with the bridge, and the outlines of selection,
 * hover, drag, handles, pins and the bubble drawn over it on the app side (their thickness follows
 * the zoom; inside the page they would vanish at 25%). A sleeping artboard shows its still instead
 * of the iframe; clicking it (a real button, so the keyboard works too) wakes it.
 */
export const ArtboardFrame = memo(function ArtboardFrame({
  id,
  name,
  title,
  frameHtml,
  frameKey,
  viewport,
  width,
  height,
  left,
  top = 0,
  zoom = 1,
  selected = false,
  selection,
  hover,
  onEvent,
  register,
  drop,
  selectionBar,
  pins,
  onPin,
  overlay,
  onResizeStart,
  onResizeFit,
  onHandleHover,
  bridge,
  live = true,
  still,
  sharp,
  drawing = false,
  backdrop,
  onWake,
  header = true,
  onSelectArtboard,
  onFocusArtboard,
  onNamePointerDown,
  onNameRest,
  moving = false,
  actions,
  nameHint,
  tag,
  platform,
  device,
  deviceTitle,
  behind,
  caption,
  onCaption,
  captionHint = 'Edit the caption',
  wakeLabel,
}: ArtboardFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  // A document loading (a still that wakes, a reload): the still, or the page's background, stays
  // on top until the bridge says the page was `painted`, so it does not flash white. Then the still
  // stays behind a page that hides it: Chrome drops the pixels of an iframe that leaves the screen,
  // and for the frame it takes to draw them again what is behind shows.
  const loaded = live ? frameKey : undefined
  const [painted, setPainted] = useState<{
    loaded: number | undefined
    done: boolean
    opaque: boolean
  }>({
    loaded,
    done: false,
    opaque: false,
  })
  if (painted.loaded !== loaded) setPainted({ loaded, done: false, opaque: false })
  const covered = !(painted.done && painted.loaded === loaded) || (drawing && Boolean(still))
  const seeThrough = covered || painted.opaque
  const handleEvent = useCallback(
    (event: ArtboardChannelEvent) => {
      if (event.type === 'painted') {
        const { opaque } = event
        setPainted((current) => ({ ...current, done: true, opaque }))
      }
      onEvent(id, event)
    },
    [onEvent, id],
  )
  const channel = useArtboardChannel(frame, handleEvent, {
    ...(bridge?.maxHtmlBytes ? { maxHtmlBytes: bridge.maxHtmlBytes } : {}),
  })
  useEffect(() => {
    if (!live) return
    register(id, { channel, frame })
    return () => register(id, undefined)
  }, [register, id, channel, live])
  // Asleep, no srcdoc is kept either (hundreds of KB per artboard with the bridge).
  const srcDoc = useMemo(
    () =>
      live
        ? createArtboardSrcDoc(frameHtml, {
            ...bridge,
            origin: window.location.origin,
            mode: 'canvas',
            viewportHeight: viewHeight(viewport),
          })
        : '',
    [live, frameHtml, viewport, bridge],
  )
  const inverse = 1 / zoom
  const container = useRef<HTMLDivElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const outline = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  useCanvasMotion(container, Boolean(selection || pins?.length))
  const shift = useKeepInside(bubble, outline, Boolean(selection && selectionBar))
  const labelShift = useKeepInside(label, outline, Boolean(selection), 4)
  const area = useVisibleArea(container, Boolean(pins?.length))
  const restStart = useRef<number | undefined>(undefined)

  return (
    <section
      aria-label={name}
      className="c4a-artboard"
      data-artboard-id={id}
      data-selected={selected || undefined}
      data-moving={moving || undefined}
      style={left === undefined ? { width } : { position: 'absolute', top, left, width }}
    >
      {header ? (
        <div
          className="c4a-artboard-header"
          style={{
            width: width * zoom,
            transform: `scale(${inverse})`,
            ...(device ? { bottom: `calc(100% + ${deviceTop(device)}px)` } : {}),
          }}
        >
          <button
            className="c4a-artboard-name"
            data-draggable={onNamePointerDown ? '' : undefined}
            onClick={() => onSelectArtboard?.(id)}
            onDoubleClick={() => onFocusArtboard?.(id)}
            onPointerDown={onNamePointerDown ? (event) => onNamePointerDown(event, id) : undefined}
            onPointerEnter={onNameRest ? () => (restStart.current = Date.now()) : undefined}
            onPointerLeave={
              onNameRest
                ? () => {
                    const since = restStart.current
                    restStart.current = undefined
                    if (since !== undefined && Date.now() - since >= NAME_REST_MS) onNameRest()
                  }
                : undefined
            }
            title={nameHint}
            type="button"
          >
            {onNamePointerDown ? <GripIcon className="c4a-artboard-grip" size={12} /> : null}
            {behind ? (
              <span className="c4a-behind-dot" role="img" aria-label={behind} title={behind} />
            ) : null}
            <span className="c4a-artboard-label">{name}</span>
            {platform ? (
              <span className="c4a-artboard-tag c4a-artboard-platform">{platform}</span>
            ) : null}
            {tag ? <span className="c4a-artboard-tag">{tag}</span> : null}
          </button>
          {actions ? <div className="c4a-artboard-actions">{actions}</div> : null}
          {caption ? (
            <ArtboardCaption
              caption={caption}
              hint={captionHint}
              onChange={onCaption ? (text) => onCaption(id, text) : undefined}
            />
          ) : null}
        </div>
      ) : null}
      {device ? <DeviceBody platform={device} title={deviceTitle ?? name} /> : null}
      <div
        className="c4a-artboard-page"
        ref={container}
        style={{
          width,
          height,
          ...(device ? { borderRadius: pageRadius(device) } : {}),
          ...(seeThrough && backdrop ? { backgroundColor: backdrop } : {}),
        }}
      >
        {/* Every reload (undo, redo, screen switch, a change from outside) mounts a new iframe with
            a fresh context: undoing back to the loaded HTML leaves the same `srcdoc` (no
            navigation), and `ready`, the selection and the channel all expect a new document per
            `frameKey`. */}
        {live ? (
          <iframe
            className="c4a-artboard-iframe"
            key={frameKey}
            ref={frame}
            sandbox={ARTBOARD_SANDBOX}
            srcDoc={srcDoc}
            style={{
              width,
              height,
              ...(seeThrough ? { backgroundColor: covered ? backdrop : 'transparent' } : {}),
            }}
            title={title ?? name}
          />
        ) : null}
        {still && seeThrough ? (
          <button
            aria-hidden={covered ? undefined : true}
            aria-label={wakeLabel ?? name}
            className="c4a-still"
            data-behind={covered ? undefined : ''}
            disabled={live}
            onClick={live ? undefined : onWake}
            style={{ width, height: still.pageHeight }}
            type="button"
          >
            <img alt="" draggable={false} src={still.url} />
            {sharp && covered ? (
              <img
                alt=""
                className="c4a-still-sharp"
                draggable={false}
                src={sharp.url}
                style={{ height: sharp.pageHeight }}
              />
            ) : null}
          </button>
        ) : null}
        {!live && !still ? (
          <button
            aria-label={wakeLabel ?? name}
            className="c4a-still c4a-still-blank"
            onClick={onWake}
            style={{ width, height }}
            type="button"
          />
        ) : null}
        {device ? <DeviceCamera platform={device} /> : null}
        {overlay}
        {hover && !sameRect(hover.rect, selection?.rect) ? (
          <div
            aria-hidden
            className="c4a-outline c4a-outline-hover"
            style={{
              ...box(hover.rect),
              boxShadow: `0 0 0 ${(hover.emphasis ? 2 : 1) * inverse}px var(--c4a-accent)`,
            }}
          />
        ) : null}
        {drop?.guides.map((guide) => (
          <div
            aria-hidden
            className="c4a-guide"
            key={`${guide.x}-${guide.y}-${guide.width}-${guide.height}`}
            style={{
              left: guide.x,
              top: guide.y,
              width: guide.width <= 1 ? inverse : guide.width,
              height: guide.height <= 1 ? inverse : guide.height,
            }}
          />
        ))}
        {drop?.rect ? (
          <div
            aria-hidden
            className={`c4a-drop c4a-drop-${drop.kind}`}
            style={{
              ...box(drop.rect),
              boxShadow:
                drop.kind === 'box' ? `inset 0 0 0 ${2 * inverse}px var(--c4a-accent)` : undefined,
              // The line is 2 page px; at a low zoom it would vanish, so it thickens with it.
              ...(drop.kind === 'line'
                ? drop.rect.width <= 2
                  ? { width: 2 * inverse, marginLeft: (2 - 2 * inverse) / 2 }
                  : { height: 2 * inverse, marginTop: (2 - 2 * inverse) / 2 }
                : {}),
            }}
          />
        ) : null}
        {selection ? (
          <>
            <div
              aria-hidden
              className="c4a-outline"
              ref={outline}
              style={{
                ...box(selection.rect),
                boxShadow: `0 0 0 ${2 * inverse}px var(--c4a-accent)`,
              }}
            />
            {selectionBar
              ? RESIZE_HANDLES.map((handle) => {
                  const key = `${handle.x},${handle.y}`
                  const corner = handle.x !== 0 && handle.y !== 0
                  const side = (corner ? HANDLE : HANDLE - 1) * inverse
                  return (
                    <span
                      aria-hidden
                      className="c4a-handle"
                      data-corner={corner || undefined}
                      data-handle={key}
                      data-interactive={onResizeStart ? true : undefined}
                      key={key}
                      onDoubleClick={onResizeFit ? () => onResizeFit(handle) : undefined}
                      onPointerEnter={onHandleHover ? () => onHandleHover(true) : undefined}
                      onPointerLeave={onHandleHover ? () => onHandleHover(false) : undefined}
                      onPointerDown={
                        onResizeStart ? (event) => onResizeStart(event, handle) : undefined
                      }
                      style={{
                        left:
                          selection.rect.x + (selection.rect.width * (handle.x + 1)) / 2 - side / 2,
                        top:
                          selection.rect.y +
                          (selection.rect.height * (handle.y + 1)) / 2 -
                          side / 2,
                        width: side,
                        height: side,
                        borderWidth: inverse,
                        cursor: onResizeStart ? resizeCursor(handle) : undefined,
                      }}
                    />
                  )
                })
              : null}
            <span
              className="c4a-selection-label"
              ref={label}
              style={{
                translate: `${labelShift.x * inverse}px ${labelShift.y * inverse}px`,
                // With the bubble above the element, the label goes below it.
                ...(selectionBar
                  ? {
                      left: selection.rect.x,
                      top: selection.rect.y + selection.rect.height,
                      transform: `scale(${inverse})`,
                      transformOrigin: 'top left',
                      marginTop: 4 * inverse,
                    }
                  : {
                      left: selection.rect.x,
                      bottom: `calc(100% - ${selection.rect.y}px)`,
                      transform: `scale(${inverse})`,
                      transformOrigin: 'bottom left',
                    }),
              }}
            >
              {selection.label}
            </span>
          </>
        ) : null}
        {pins?.map((pin) => {
          const at = pinPlace(
            pin.rect,
            area ?? { left: 0, top: 0, right: width, bottom: height },
            inverse,
          )
          return at ? (
            <div
              className="c4a-pin-slot"
              key={pin.id}
              style={{
                left: at.left,
                top: at.top,
                transform: `scale(${inverse})`,
              }}
            >
              <CommentPin
                active={pin.active}
                authorAvatarUrl={pin.authorAvatarUrl}
                authorName={pin.authorName}
                label={pin.label}
                onClick={() => onPin?.(pin.id)}
                pending={pin.pending}
                withAssistant={pin.withAssistant}
              />
            </div>
          ) : null
        })}
      </div>
      {selection && selectionBar ? (
        // Outside the clipped area: at the top of the page the bar goes above the element instead
        // of covering its text.
        <div
          className="c4a-selection-bar"
          ref={bubble}
          style={{
            ...bubbleStyle(selection.rect, zoom),
            translate: `${shift.x * inverse}px ${shift.y * inverse}px`,
          }}
        >
          {selectionBar}
        </div>
      ) : null}
    </section>
  )
})

function box(rect: ArtboardRect): CSSProperties {
  return { left: rect.x, top: rect.y, width: rect.width, height: rect.height }
}

/**
 * Where the bubble goes, always outside the element's content: above it, aligned left (the
 * default); without room above, below (a short element) or inside its top (a tall one, where
 * "below" would be far out of view).
 */
function bubbleStyle(rect: ArtboardRect, zoom: number): CSSProperties {
  const inverse = 1 / zoom
  if (rect.y * zoom >= BUBBLE_SPACE) {
    return {
      left: rect.x,
      top: rect.y,
      transform: `translate(0, -100%) scale(${inverse})`,
      transformOrigin: 'bottom left',
      marginTop: -8 * inverse,
    }
  }
  if (rect.height * zoom > TALL_SELECTION) {
    return {
      left: rect.x,
      top: rect.y,
      transform: `scale(${inverse})`,
      transformOrigin: 'top left',
      marginTop: 8 * inverse,
      marginLeft: 8 * inverse,
    }
  }
  return {
    left: rect.x,
    top: rect.y + rect.height,
    transform: `scale(${inverse})`,
    transformOrigin: 'top left',
    // The selection label goes below the element: the bubble comes after it.
    marginTop: 26 * inverse,
  }
}

/**
 * Where a pin goes: at the element's top right corner, with the balloon fully inside the visible
 * part of the page. An element out of the visible part shows no pin instead of stacking pins at
 * the edge.
 */
function pinPlace(rect: ArtboardRect, area: LocalArea, inverse: number) {
  if (
    rect.x >= area.right ||
    rect.x + rect.width <= area.left ||
    rect.y >= area.bottom ||
    rect.y + rect.height <= area.top
  )
    return undefined
  const left = Math.max(
    area.left,
    Math.min(rect.x + rect.width, area.right - PIN_SPACE * 1.6 * inverse),
  )
  const top = Math.min(Math.max(rect.y, area.top + PIN_SPACE * inverse), area.bottom - 4 * inverse)
  return { left, top }
}

function sameRect(a: ArtboardRect, b?: ArtboardRect) {
  return Boolean(b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
}
