/**
 * Protocol between the host app and the bridge running inside each artboard iframe.
 *
 * Host → artboard: `{ __c4a: 'command', id, command }`. Every command gets exactly ONE `result`
 * event back with the same `id` (`editText` only answers when the edit ends).
 * Artboard → host: `{ __c4aEvent: type, ...fields }` (see {@link ArtboardEvent}).
 *
 * Everything that comes from the artboard is untrusted: its HTML was written by a model (or a
 * person) and may run scripts that post messages shaped like the bridge's. So the host only
 * accepts messages whose `source` is its own iframe's `contentWindow` and whose origin is opaque
 * (`"null"`), rebuilds each payload into a fresh object with guaranteed shape and size limits
 * ({@link sanitizeArtboardEvent}), and only stores HTML that arrives as the answer to a command it
 * sent. A page that forges the bridge can, at most, change its own isolated draft.
 */
import type { ExportSnapshot } from './export/svg.js'

/** Message key of a host → artboard command. */
export const COMMAND_KEY = '__c4a'
/** Message key of an artboard → host event. */
export const EVENT_KEY = '__c4aEvent'

/** Default ceiling for the HTML of one artboard (characters, roughly bytes): 400 KB. */
export const DEFAULT_MAX_HTML_BYTES = 400 * 1024
/** Ceiling for the HTML of one inserted element (characters). */
export const DEFAULT_MAX_INSERT_HTML = 4000

/** Default prefix of the bridge's attributes: `data-c4a-node`, `data-c4a-locked`… */
export const DEFAULT_ATTRIBUTE_PREFIX = 'c4a'

/**
 * Names of the attributes the bridge reads or writes for a given prefix. `locked`, `cta`,
 * `section`, `row` and `column` belong to the page (they stay in the saved HTML); the others are
 * bridge-only and never reach the saved HTML.
 */
export function artboardAttributes(prefix: string = DEFAULT_ATTRIBUTE_PREFIX) {
  const data = `data-${prefix}`
  return {
    /** Ephemeral id of each element (`n123`), rebuilt on every load. */
    node: `${data}-node`,
    /** Locks an element: no drag, text edit or style change until unlocked. */
    locked: `${data}-locked`,
    /** Marks a call-to-action (clicks pick it before its inner text; "Button" text style). */
    cta: `${data}-cta`,
    /** Marks a page section (outline guides, where new sections go). */
    section: `${data}-section`,
    /** Marks a row of columns (default `structure.row`). */
    row: `${data}-row`,
    /** Marks a column (default `structure.column`). */
    column: `${data}-column`,
    /** Marks the tags the bridge adds (its script, styles, preview hosts). */
    bridge: `${data}-bridge`,
    /** Marks the base head/CSS tags from the config. */
    base: `${data}-base`,
  }
}

/** Rectangle in the artboard iframe's viewport (page px, before the canvas zoom). */
export type ArtboardRect = { x: number; y: number; width: number; height: number }

/**
 * First `data-<prefix>-*` attribute of an element that names it in the page's contract (`cta`,
 * `section`…), without the prefix: `data-c4a-cta="buy"` → `{ name: 'cta', value: 'buy' }`.
 */
export type ArtboardMarker = { name: string; value: string }

/** Ancestor of the picked element, from `<body>` down to the parent: the selection breadcrumb. */
export type ArtboardAncestor = {
  nodeId: string
  tag: string
  id: string
  classes: string[]
  marker: ArtboardMarker | null
}

export type ArtboardInheritedValue = {
  property: string
  value: string
  from: ArtboardAncestor
}

/**
 * An element inside the artboard. `nodeId` (`data-<prefix>-node`) is only valid until the
 * artboard reloads; `path` (child indexes from `<body>`, "2.0.1") survives a reload of the same
 * HTML (undo, desktop/mobile switch).
 */
export type ArtboardNode = {
  nodeId: string
  path: string
  tag: string
  id: string
  classes: string[]
  /** Short visible text. */
  text: string
  rect: ArtboardRect
  /** Computed styles a properties panel shows. */
  styles: Record<string, string>
  /** Declarations of the element's own `style=""`. */
  inline: Record<string, string>
  /** Rules from the page's style sheets that match the element, in document order. */
  rules: { selector: string; declarations: Record<string, string> }[]
  /**
   * Inherited properties (color, font…) the element does not declare, with the value it gets and
   * the nearest ancestor that declares them.
   */
  inherited: ArtboardInheritedValue[]
  /** Parent layout: alignment controls only make sense in a flex parent. */
  parent: { display: string; flexDirection: string } | null
  /** `href`, `src`, `alt`… and the `data-<prefix>-*` contract attributes (all for a `kind`). */
  attributes: Record<string, string>
  marker: ArtboardMarker | null
  ancestors: ArtboardAncestor[]
  /** Only text and inline children: the text can be edited in place. */
  editableText: boolean
  /** Hidden by the editor (`display: none` inline). */
  hidden: boolean
  /**
   * The element or an ancestor has `data-<prefix>-locked`: the bridge refuses to drag, edit text
   * or change style/structure of it until it is unlocked.
   */
  locked: boolean
  childCount: number
  /** Component kind from the config's `kinds`; absent = no kind. */
  kind?: string
  /** Inside an `overlay` kind (a popup) opened on the canvas: Escape closes it. */
  inOverlay?: boolean
  /**
   * Fingerprint of the element's HTML (absent for `<body>`): changes when it or a descendant
   * changes. Compare this, not the new selection object of every edit, to refresh a thumbnail.
   * Only sent with `select` and after a change; previews (`applyStyle` with `preview`) skip it so
   * the HTML is not hashed on every tick.
   */
  htmlHash?: string
}

/**
 * Static preview of an atomic block kind on the canvas (`previews` command), for blocks that do
 * not run there (embeds, players, third-party widgets). The state comes from the block: the
 * first of `detailAttributes` with a value (prefixed by `detailPrefix`); otherwise `configured`
 * when `state` matches (attribute `name` present on the block or on its descendant `selector`,
 * and matching `pattern`); otherwise `empty`. `minHeight` only applies to a non-iframe root.
 */
export type ArtboardPreviewSpec = {
  title: string
  detailAttributes?: string[]
  detailPrefix?: string
  state?: { name: string; selector?: string; pattern?: string }
  configured?: string
  empty?: string
  minHeight?: number
  /**
   * Image instead of the stripes (`url("data:image/svg+xml;utf8,…")`): the text turns transparent
   * and, in the empty state, shows over a darkened image.
   */
  backgroundImage?: string
  /** Block attribute holding an `https` cover image URL: when set, it is the preview background. */
  imageAttribute?: string
  /**
   * Drawn preview instead of the striped box: the host builds the markup and the bridge puts it
   * in a shadow root inside the block's root, hiding the block's children. `html` when the block
   * is configured, `emptyHtml` when not; `{{detail}}` becomes the (escaped) value of the first
   * `detailAttributes` with content. The block takes the preview's height. An element with
   * `data-<prefix>-preview-action="x"` tells the host (`previewAction` event) on click, besides
   * picking the block.
   */
  html?: string
  emptyHtml?: string
  /**
   * Per-block preview instead of `html`/`emptyHtml`: the host renders one preview per value of
   * `attribute` found in the page and sends `html[value]` (missing attribute = `''`). A value the
   * host has not sent yet keeps the block's previous preview, without flashing the drawn one.
   */
  variants?: { attribute: string; html: Record<string, string> }
}

/**
 * A text style of the page: the computed typography of the first element of each type (`h1`…
 * `h4`, paragraph, call-to-action) the page has.
 */
export type ArtboardTextStyle = {
  id: 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'cta'
  declarations: Record<string, string>
}

/** Where a style change applies: `base` = `style=""` (all screens); `mobile` = `@media`. */
export type ArtboardStyleScope = 'base' | 'mobile'

/** Node of the artboard's layer tree. */
export type ArtboardTreeNode = {
  nodeId: string
  tag: string
  id: string
  classes: string[]
  marker: ArtboardMarker | null
  text: string
  hidden: boolean
  kind?: string
  children: ArtboardTreeNode[]
}

/** Element under the pointer (or under a layer row): only what an outline needs. */
export type ArtboardHover = {
  nodeId: string
  tag: string
  id: string
  marker: ArtboardMarker | null
  rect: ArtboardRect
}

/** Labels of empty blocks and outline colors (plain CSS colors: hex or rgb/rgba). */
export type ArtboardGuides = {
  labels: { section: string; column: string; box: string }
  theme: { line: string; soft: string; fg: string; bg: string }
}

export type ArtboardDropPosition = 'before' | 'after' | 'inside'

/** Commands the host sends to the artboard. Each one is answered by one `result` event. */
export type ArtboardCommand =
  /** Selects an element by `nodeId` or `path` (nothing = clear). Answers `selection`. */
  | { type: 'select'; nodeId?: string; path?: string }
  /** Hover outline driven by the host (e.g. hovering a layer row); no id = clear. */
  | { type: 'highlight'; nodeId?: string }
  /** Layer tree of the page. Answers `tree`. */
  | { type: 'tree' }
  /** Clean HTML of the page, with nothing the bridge added. Answers `html`. */
  | { type: 'serialize' }
  /** Ends the open text edit, keeping what was typed (its `editText` answers first). */
  | { type: 'finishEdit' }
  /**
   * Current tool. `pan` disables hover; `comment` = pick mode: hover highlights and a click emits
   * the `comment` event instead of selecting; `insert` = shows where a new element would go
   * (`insert: 'section'` between sections, `'element'` in any flow) and a click emits `insertAt`.
   */
  | {
      type: 'setTool'
      tool: 'select' | 'pan' | 'comment' | 'insert'
      insert?: 'section' | 'element'
    }
  /** Typography of the page's headings, paragraph and call-to-action. Answers `textStyles`. */
  | { type: 'textStyles' }
  /** Previews of atomic blocks, by `kind` (replaces the previous set entirely). */
  | { type: 'previews'; previews: Record<string, ArtboardPreviewSpec> }
  /** Outlines of structural blocks (empty sections, columns, containers); `null` turns them off. */
  | { type: 'guides'; guides: ArtboardGuides | null }
  /** Opens the `overlay` kind (popup) of the element, or the page's first, and selects its box. */
  | { type: 'overlay'; nodeId?: string; open: boolean }
  /** Several attributes in one undo step; `null` removes. */
  | { type: 'setAttributes'; nodeId: string; attributes: Record<string, string | null> }
  /** `--*` variables declared on `:root`/`html` (or the `<html>` style), with current values. */
  | { type: 'getRootVariables' }
  /** Standalone document with just the element and the page CSS (for a chip/thumbnail). */
  | { type: 'snapshot'; nodeId: string }
  /**
   * Low-resolution image of the whole artboard: `width` px wide and at most `maxHeight` px tall.
   * Lets the host replace an idle iframe by an image. Answers `thumbnail`. `settle` first waits
   * (a few seconds at most) for the page's images and web fonts, as an export does: a capture
   * measures and draws the page as it ends up, not half loaded. Animations show settled (finite
   * ones over, endless ones at their start), or as they are `time` ms after they start. `settle`
   * as a number waits that many ms at most, and the answer's `settled` says whether it was enough.
   */
  | {
      type: 'thumbnail'
      width?: number
      maxHeight?: number
      settle?: boolean | number
      /** Wider than the page, for a screen with more pixels than it (default: at most its width). */
      enlarge?: boolean
      time?: number
    }
  /**
   * The page's CSS and Web Animations API animations: `play`, `pause`, `restart`, or `seek` to
   * `time` ms (which pauses them); without an action, only their state. What a script animates by
   * itself is not reached. Answers `motion`.
   */
  | { type: 'motion'; action?: 'play' | 'pause' | 'restart' | 'seek'; time?: number }
  /**
   * Copy of the page for an export (`inlineSnapshot` in `canvas4agents/export` makes it an SVG):
   * its body as XHTML, its style sheets, its size; with `path`, the box of that element, and with
   * `transparent`, no page background (and, with `path`, nothing but the element). Waits up to
   * 8 s for images and fonts. Animations show settled, or as they are at `time` ms; with
   * `animated` the copy keeps them running. Answers `exportSnapshot`.
   */
  | {
      type: 'exportSnapshot'
      path?: string
      transparent?: boolean
      time?: number
      animated?: boolean
      /** Waits this many ms at most (default 8 s); `settled` says whether it was enough. */
      settle?: number
    }
  /** Writes a `--*` variable on the `<html>` style, which beats the `:root` rule. */
  | { type: 'setRootVariable'; name: string; value: string; preview?: boolean }
  /** Describes the element at `path` (`''` = `<body>`) without changing the selection. */
  | { type: 'inspect'; path: string }
  /** Scroll mode: scrolls the document to `y` px (e.g. after a reload). */
  | { type: 'scrollTo'; y: number }
  /** A finger's tap the host took (page px): what a click there would do. */
  | { type: 'tap'; x: number; y: number }
  /** Scroll mode: scrolls to the element at `path` if it is out of view. */
  | { type: 'reveal'; path: string }
  /** Opens the in-place text editor. Answers when the edit ends (Enter, Escape, blur). */
  | { type: 'editText'; nodeId: string }
  /**
   * Changes inline styles (`null` removes a declaration; a trailing `!important` is kept).
   * `scope: 'mobile'` writes to a `@media` rule tied to a class of the element. `preview` changes
   * the DOM without answering HTML (no undo step per drag tick). `fontHref` loads a Google Fonts
   * sheet the page does not have yet.
   */
  | {
      type: 'applyStyle'
      nodeId: string
      declarations: Record<string, string | null>
      scope?: ArtboardStyleScope
      preview?: boolean
      fontHref?: string
    }
  /** Replaces the element's text (a single inner wrapper keeps its style). */
  | { type: 'setText'; nodeId: string; text: string }
  /** `null` removes. Refuses `on*`, `javascript:` URLs and the bridge's own attributes. */
  | { type: 'setAttribute'; nodeId: string; name: string; value: string | null }
  /** Hides with inline `display: none` (or shows again). */
  | { type: 'setHidden'; nodeId: string; hidden: boolean }
  | { type: 'remove'; nodeId: string }
  /** Copies the element after itself, with fresh ids and mobile classes. */
  | { type: 'duplicate'; nodeId: string }
  /** Moves one step among siblings, or next to/inside another element. */
  | { type: 'move'; nodeId: string; direction: 'up' | 'down' }
  | { type: 'move'; nodeId: string; targetId: string; position: ArtboardDropPosition }
  /** Replaces the whole element with other HTML. */
  | { type: 'replace'; nodeId: string; html: string }
  /**
   * Drag from a handle outside the iframe: `x`/`y` in page px. `free` = free position (offset
   * with guides) instead of reordering in the flow.
   */
  | { type: 'dragStart'; nodeId: string; x?: number; y?: number; free?: boolean }
  | { type: 'dragMove'; x: number; y: number }
  | { type: 'dragEnd'; commit: boolean }
  /**
   * Rectangles of elements by path (comment pins); when the tag at the path does not match, looks
   * for the same tag + text start (the element moved). Answers `located`.
   */
  | { type: 'locate'; anchors: { path: string; tag: string; text: string }[] }
  /** Boxes whose corners do not follow the rounded box around them. Answers `corners`. */
  | { type: 'corners' }
  /** Measures for resize handles: the parent, the siblings and an image's natural size. */
  | { type: 'measure'; nodeId: string }
  /**
   * Inserts host-provided HTML near the selected element (`section` = after its section), or at
   * a point from the `insertAt` event (`targetId` + `position`).
   */
  | {
      type: 'insert'
      nodeId?: string
      html: string
      placement?: 'auto' | 'section'
      targetId?: string
      position?: ArtboardDropPosition
    }
  /**
   * A free-hand stroke over the page, in page px: `path` is its filled outline (`M`, `L`, `Q`,
   * `A`, `Z` only), `box` its bounds and `color` a hex color (or `currentColor`). It goes into the
   * last `<svg data-component="sketch">` directly under `<body>`, which grows to hold it, or into
   * a new one (none yet, or `newSketch`). One answer with HTML, so one undo step per stroke.
   */
  | {
      type: 'appendSketchStroke'
      path: string
      box: ArtboardRect
      color: string
      newSketch?: boolean
    }

/** Element found by path (`locate`). */
export type ArtboardLocated = { tag: string; rect: ArtboardRect }

/**
 * A box near a rounded corner of the box around it whose radius (`inner`) is not that corner's
 * (`outer`) minus the `distance` between their edges, in px. `path` is the inner box.
 */
export type ArtboardCorner = { path: string; outer: number; distance: number; inner: number }

/** Answer of `measure`, in page px. */
export type ArtboardMeasure = {
  /** Content box of the parent (no border, no padding) and its `display`. */
  parent: { rect: ArtboardRect; display: string } | null
  siblings: ArtboardRect[]
  /** Natural size of an image (`naturalWidth`/`naturalHeight`); `null` outside `<img>`. */
  natural: { width: number; height: number } | null
}

/**
 * Standalone document of one element as it looks on the page: a full HTML document (no script,
 * with the canvas CSP) for an empty sandboxed iframe, and the element's size in page px.
 */
export type ArtboardSnapshot = {
  html: string
  width: number
  height: number
  /** Canvas viewport: render the document at this size and crop to the element. */
  viewportWidth: number
  viewportHeight: number
}

/**
 * Image of the artboard (`thumbnail` command): the image, its size in px and the part of the page
 * it covers (`pageWidth` × `pageHeight`, from the top; the rest was left out). `fullHeight` is the
 * page's whole height, when the bridge reports it: more than `pageHeight` means a cropped image.
 * `settled` (with `settle` in ms): whether the page's style sheets, images and fonts came in time.
 */
export type ArtboardThumbnail = {
  blob: Blob
  width: number
  height: number
  pageWidth: number
  pageHeight: number
  fullHeight?: number
  settled?: boolean
  /** The page has photos or web fonts from the web, which this image does not show. */
  lacks?: boolean
}

/** Answer of `motion`, in ms. */
export type ArtboardMotion = {
  /** Animations found; 0 = nothing to play. */
  count: number
  /** When the last one ends; an endless one counts one iteration. */
  duration: number
  infinite: boolean
  /** Time since they started (past `duration` when `infinite`). */
  time: number
  playing: boolean
  /** When the last animation that ends is over; 0 without one. */
  end: number
  /** How long the endless ones take to be back where they were, all together; 0 without one. */
  loop: number
  /** When every endless one has started. */
  loopStart: number
}

export type ArtboardResult = {
  ok: boolean
  /**
   * Short error code: `not_found`, `invalid`, `locked`, `atomic`, `not_text`, `too_large`,
   * `busy`, `timeout`, `reloaded`, `detached`, `not_ready`, `failed`…
   */
  error?: string
  /** Clean HTML of the page after a change (store it as a new version / history step). */
  html?: string
  selection?: ArtboardNode | null
  /** Answer of `inspect`: describes without changing the selection. */
  node?: ArtboardNode | null
  tree?: ArtboardTreeNode | null
  variables?: Record<string, string>
  located?: Record<string, ArtboardLocated>
  textStyles?: ArtboardTextStyle[]
  corners?: ArtboardCorner[]
  measure?: ArtboardMeasure
  snapshot?: ArtboardSnapshot
  thumbnail?: ArtboardThumbnail
  motion?: ArtboardMotion
  exportSnapshot?: ExportSnapshot
}

/** Events the artboard sends to the host. */
export type ArtboardEvent =
  /** The document loaded (also after every reload); `height` is the content height. */
  | { type: 'ready'; height: number }
  /** The content height changed: resize the iframe (canvas mode). */
  | { type: 'size'; height: number }
  /**
   * The loaded page was drawn on screen, with the fonts and images in view (canvas mode). `opaque`:
   * its background hides what is behind the iframe.
   */
  | { type: 'painted'; opaque: boolean }
  /** Element under the pointer (`null` = none). */
  | { type: 'hover'; node: ArtboardHover | null }
  /** The user picked an element on the canvas (`null` = cleared). */
  | { type: 'select'; node: ArtboardNode | null }
  /** Click (or drop) in insert mode: where the new element goes. `keep` = Shift held. */
  | { type: 'insertAt'; targetId: string; position: ArtboardDropPosition; keep: boolean }
  /** Click in comment mode: the element to comment on (the selection does not change). */
  | { type: 'comment'; node: ArtboardNode }
  /** Double click on a text: answer with `editText` to open the editor. */
  | { type: 'dblclick'; nodeId: string }
  /** Click on a `data-<prefix>-preview-action` element of a drawn preview; the block is picked. */
  | { type: 'previewAction'; nodeId: string; action: string }
  /** Key typed right after a comment-mode click, before the host's composer took focus. */
  | { type: 'typed'; text: string }
  /** Keyboard event forwarded to the host (shortcuts work while the iframe has focus). */
  | {
      type: 'key'
      phase: 'down' | 'up'
      key: string
      code: string
      meta: boolean
      ctrl: boolean
      shift: boolean
      alt: boolean
    }
  /** Wheel forwarded to the host's pan/zoom (canvas mode without `scroll`). */
  | {
      type: 'wheel'
      deltaX: number
      deltaY: number
      deltaMode: number
      zoom: boolean
      shift: boolean
      x: number
      y: number
    }
  /** Current rectangles of the selected and hovered elements (after scroll/resize). */
  | { type: 'rects'; selected: ArtboardRect | null; hovered: ArtboardRect | null }
  /** Scroll mode: the document scrolled inside the iframe (vertical position in px). */
  | { type: 'scroll'; y: number }
  /** Drag in progress: where the element would land (`null` = nowhere, or the drag ended). */
  | {
      type: 'drag'
      indicator: ArtboardRect | null
      kind: 'line' | 'box'
      /** Free-position guides (edges and centers the element snapped to). */
      guides: ArtboardRect[]
    }
  /** Dropped in the flow: answer with the `move` command (the bridge never moves on its own). */
  | { type: 'drop'; nodeId: string; targetId: string; position: ArtboardDropPosition }
  /** Dropped in free position: answer with `applyStyle` (`position`, `left`, `top`). */
  | { type: 'freeDrop'; nodeId: string; declarations: Record<string, string> }
  /** Answer to a command (handled by {@link ArtboardChannel}). */
  | { type: 'result'; id: string; result: ArtboardResult }

export type SanitizeOptions = {
  /** Ceiling for HTML in answers (characters). Default {@link DEFAULT_MAX_HTML_BYTES}. */
  maxHtmlBytes?: number
}

/** Image types a thumbnail may have: what a canvas encodes, never SVG (it could load the network). */
const THUMBNAIL_TYPES = ['image/webp', 'image/png', 'image/jpeg']
/** Well above 20 Mpx in WebP, and most in PNG; bigger than this did not come from the bridge. */
const THUMBNAIL_MAX_BYTES = 24 * 1024 * 1024

const LIMITS = {
  path: 400,
  tag: 40,
  id: 120,
  className: 100,
  classCount: 24,
  text: 200,
  treeText: 60,
  selector: 400,
  declarationName: 80,
  declarationValue: 600,
  declarationCount: 80,
  ruleCount: 20,
  attributeCount: 40,
  attributeValue: 2_000,
  ancestorCount: 30,
  inheritedCount: 20,
  treeNodes: 1_000,
  treeDepth: 60,
  markerValue: 80,
  variableCount: 100,
  errorCode: 40,
  key: 30,
} as const

/** Coordinate ceiling: far above any real page. */
const COORDINATE_LIMIT = 100_000
/** Ceiling of an animation time: a day. */
const MOTION_MAX_MS = 86_400_000
const NODE_ID = /^n\d{1,7}$/
const PATH = /^(\d{1,5}(\.\d{1,5}){0,80})?$/
const TAG = /^[a-z][a-z0-9-]*$/
const DECLARATION_NAME = /^-{0,2}[a-zA-Z][a-zA-Z0-9-]*$/
const ATTRIBUTE_NAME = /^[a-z][a-z0-9-]*$/
const KIND = /^[a-z][a-z0-9-]{0,39}$/
const HTML_HASH = /^[0-9a-z]{1,8}\.[0-9a-z]{1,8}$/

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function finite(value: unknown, min = -COORDINATE_LIMIT, max = COORDINATE_LIMIT): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : null
}

/** Finite number in (0, max]; otherwise `null`, without clamping. */
function inRange(value: unknown, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max
    ? value
    : null
}

function nodeId(value: unknown): string | null {
  return typeof value === 'string' && NODE_ID.test(value) ? value : null
}

function tag(value: unknown): string | null {
  return typeof value === 'string' && value.length <= LIMITS.tag && TAG.test(value) ? value : null
}

function classes(value: unknown, max: number): string[] {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string')
        .slice(0, max)
        .map((item) => item.slice(0, LIMITS.className))
    : []
}

function rect(value: unknown): ArtboardRect | null {
  const raw = record(value)
  if (!raw) return null
  const x = finite(raw.x)
  const y = finite(raw.y)
  const width = finite(raw.width, 0)
  const height = finite(raw.height, 0)
  return x === null || y === null || width === null || height === null
    ? null
    : { x, y, width, height }
}

function marker(value: unknown): ArtboardMarker | null {
  const raw = record(value)
  if (!raw || typeof raw.name !== 'string' || !/^[a-z][a-z0-9-]{0,40}$/.test(raw.name)) return null
  return { name: raw.name, value: text(raw.value, LIMITS.markerValue) }
}

/** Name → value map in a fresh prototype-less object, with names and sizes checked. */
function declarations(value: unknown, namePattern = DECLARATION_NAME): Record<string, string> {
  const raw = record(value)
  const out: Record<string, string> = Object.create(null)
  if (!raw) return out
  let count = 0
  for (const [name, entry] of Object.entries(raw)) {
    if (count >= LIMITS.declarationCount) break
    if (name.length > LIMITS.declarationName || !namePattern.test(name)) continue
    if (typeof entry !== 'string') continue
    out[name] = entry.slice(0, LIMITS.declarationValue)
    count++
  }
  return out
}

function attributes(value: unknown): Record<string, string> {
  const raw = record(value)
  const out: Record<string, string> = Object.create(null)
  if (!raw) return out
  let count = 0
  for (const [name, entry] of Object.entries(raw)) {
    if (count >= LIMITS.attributeCount) break
    if (name.length > 60 || !ATTRIBUTE_NAME.test(name) || /^on/i.test(name)) continue
    if (typeof entry !== 'string') continue
    out[name] = entry.slice(0, LIMITS.attributeValue)
    count++
  }
  return out
}

function ancestor(value: unknown): ArtboardAncestor | null {
  const raw = record(value)
  if (!raw) return null
  const tagName = tag(raw.tag)
  if (!tagName) return null
  return {
    nodeId: nodeId(raw.nodeId) ?? '',
    tag: tagName,
    id: text(raw.id, LIMITS.id),
    classes: classes(raw.classes, 4),
    marker: marker(raw.marker),
  }
}

function parentLayout(value: unknown): ArtboardNode['parent'] {
  const raw = record(value)
  return raw ? { display: text(raw.display, 40), flexDirection: text(raw.flexDirection, 40) } : null
}

function kindField(value: unknown): { kind?: string } {
  return typeof value === 'string' && KIND.test(value) ? { kind: value } : {}
}

/** Element descriptor rebuilt with guaranteed shape and limits; `null` if a key field is bad. */
export function sanitizeArtboardNode(value: unknown): ArtboardNode | null {
  const raw = record(value)
  if (!raw) return null
  const id = nodeId(raw.nodeId)
  const tagName = tag(raw.tag)
  const box = rect(raw.rect)
  const path = typeof raw.path === 'string' && PATH.test(raw.path) ? raw.path : null
  if (!id || !tagName || !box || path === null || path.length > LIMITS.path) return null
  const rules = Array.isArray(raw.rules)
    ? raw.rules.slice(-LIMITS.ruleCount).flatMap((rule) => {
        const entry = record(rule)
        return entry && typeof entry.selector === 'string'
          ? [
              {
                selector: entry.selector.slice(0, LIMITS.selector),
                declarations: declarations(entry.declarations),
              },
            ]
          : []
      })
    : []
  return {
    nodeId: id,
    path,
    tag: tagName,
    id: text(raw.id, LIMITS.id),
    classes: classes(raw.classes, LIMITS.classCount),
    text: text(raw.text, LIMITS.text),
    rect: box,
    styles: declarations(raw.styles),
    inline: declarations(raw.inline),
    rules,
    attributes: attributes(raw.attributes),
    marker: marker(raw.marker),
    inherited: Array.isArray(raw.inherited)
      ? raw.inherited.slice(0, LIMITS.inheritedCount).flatMap((entry) => {
          const item = record(entry)
          const from = item ? ancestor(item.from) : null
          if (!item || !from || typeof item.property !== 'string') return []
          if (!DECLARATION_NAME.test(item.property) || item.property.length > 40) return []
          return [
            { property: item.property, value: text(item.value, LIMITS.declarationValue), from },
          ]
        })
      : [],
    parent: parentLayout(raw.parent),
    ancestors: Array.isArray(raw.ancestors)
      ? raw.ancestors.slice(-LIMITS.ancestorCount).flatMap((entry) => {
          const parent = ancestor(entry)
          return parent ? [parent] : []
        })
      : [],
    editableText: raw.editableText === true,
    hidden: raw.hidden === true,
    locked: raw.locked === true,
    childCount: finite(raw.childCount, 0, 100_000) ?? 0,
    ...kindField(raw.kind),
    ...(raw.inOverlay === true ? { inOverlay: true } : {}),
    ...(typeof raw.htmlHash === 'string' && HTML_HASH.test(raw.htmlHash)
      ? { htmlHash: raw.htmlHash }
      : {}),
  }
}

function sanitizeHover(value: unknown): ArtboardHover | null {
  const raw = record(value)
  if (!raw) return null
  const id = nodeId(raw.nodeId)
  const tagName = tag(raw.tag)
  const box = rect(raw.rect)
  return id && tagName && box
    ? {
        nodeId: id,
        tag: tagName,
        id: text(raw.id, LIMITS.id),
        marker: marker(raw.marker),
        rect: box,
      }
    : null
}

/** Tree with node and depth ceilings counted here, not by what the page claims. */
function sanitizeArtboardTree(value: unknown): ArtboardTreeNode | null {
  let budget: number = LIMITS.treeNodes
  function walk(entry: unknown, depth: number): ArtboardTreeNode | null {
    const raw = record(entry)
    if (!raw || budget <= 0) return null
    const id = nodeId(raw.nodeId)
    const tagName = tag(raw.tag)
    if (!id || !tagName) return null
    budget--
    const children: ArtboardTreeNode[] = []
    if (depth < LIMITS.treeDepth && Array.isArray(raw.children)) {
      for (const child of raw.children) {
        if (budget <= 0) break
        const node = walk(child, depth + 1)
        if (node) children.push(node)
      }
    }
    return {
      nodeId: id,
      tag: tagName,
      id: text(raw.id, LIMITS.id),
      classes: classes(raw.classes, 3),
      marker: marker(raw.marker),
      text: text(raw.text, LIMITS.treeText),
      hidden: raw.hidden === true,
      ...kindField(raw.kind),
      children,
    }
  }
  return walk(value, 0)
}

const TEXT_STYLE_IDS = [
  'h1',
  'h2',
  'h3',
  'h4',
  'p',
  'cta',
] as const satisfies readonly ArtboardTextStyle['id'][]

/** Largest export snapshot (characters, all strings together): a long page with data: images. */
const EXPORT_SNAPSHOT_MAX = 48 * 1024 * 1024
const EXPORT_SHEETS_MAX = 400
const CLASS_NAME = /^[A-Za-z_][\w-]{0,60}$/

/**
 * An export snapshot rebuilt with checked sizes. Its body and CSS are the page's own (untrusted)
 * text: the host only ever shows them inside an SVG image, which runs no script and loads
 * nothing, and fetches only `https` sheets named here.
 */
function sanitizeExportSnapshot(value: unknown): ExportSnapshot | null {
  const raw = record(value)
  if (!raw) return null
  const width = inRange(raw.width, COORDINATE_LIMIT)
  const height = inRange(raw.height, COORDINATE_LIMIT)
  const viewportHeight = inRange(raw.viewportHeight, COORDINATE_LIMIT)
  if (!width || !height || !viewportHeight) return null
  if (typeof raw.body !== 'string' || !/^<body[\s>]/.test(raw.body)) return null
  const strings = [raw.rootAttributes, raw.rootClass, raw.rootMarker, raw.background, raw.text]
  if (strings.some((item) => typeof item !== 'string')) return null
  if (!CLASS_NAME.test(raw.rootMarker as string)) return null
  if (!Array.isArray(raw.css) || raw.css.length > EXPORT_SHEETS_MAX) return null
  let size =
    raw.body.length + strings.reduce((sum: number, item) => sum + (item as string).length, 0)
  const css: ExportSnapshot['css'] = []
  for (const entry of raw.css) {
    const item = record(entry)
    if (item && typeof item.text === 'string') {
      size += item.text.length
      css.push({ text: item.text })
    } else if (
      item &&
      typeof item.href === 'string' &&
      /^https:\/\/[^\s"'<>]{1,2000}$/.test(item.href)
    ) {
      css.push({ href: item.href })
    }
  }
  if (size > EXPORT_SNAPSHOT_MAX) return null
  // The attributes and class go inside a tag: no way out of it.
  if (/[<>]/.test(raw.rootAttributes as string) || /["<>&]/.test(raw.rootClass as string))
    return null
  const box = raw.rect === null || raw.rect === undefined ? null : rect(raw.rect)
  if (raw.rect && (!box || box.width <= 0 || box.height <= 0)) return null
  return {
    width,
    height,
    viewportHeight,
    css,
    body: raw.body,
    rootAttributes: raw.rootAttributes as string,
    rootClass: raw.rootClass as string,
    rootMarker: raw.rootMarker as string,
    background: (raw.background as string).slice(0, 200),
    text: (raw.text as string).slice(0, 8000),
    ...(box ? { rect: box } : {}),
    ...(typeof raw.settled === 'boolean' ? { settled: raw.settled } : {}),
  }
}

/** Measured corners (from a page or an editor) rebuilt with checked paths and numbers. */
export function sanitizeCorners(value: unknown): ArtboardCorner[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 40).flatMap((entry) => {
    const item = record(entry)
    const outer = finite(item?.outer, 0)
    const distance = finite(item?.distance, 0)
    const inner = finite(item?.inner, 0)
    const path = item?.path
    return typeof path === 'string' &&
      path &&
      path.length <= LIMITS.path &&
      PATH.test(path) &&
      outer !== null &&
      distance !== null &&
      inner !== null
      ? [{ path, outer, distance, inner }]
      : []
  })
}

function sanitizeResult(value: unknown, maxHtml: number): ArtboardResult {
  const raw = record(value) ?? {}
  const result: ArtboardResult = { ok: raw.ok === true }
  if (typeof raw.error === 'string') result.error = raw.error.slice(0, LIMITS.errorCode)
  // HTML above the ceiling is not cut: saving half a page would be worse than not saving.
  if (typeof raw.html === 'string') {
    if (raw.html.length > maxHtml) return { ok: false, error: 'too_large' }
    result.html = raw.html
  }
  if ('selection' in raw) result.selection = sanitizeArtboardNode(raw.selection)
  if ('node' in raw) result.node = sanitizeArtboardNode(raw.node)
  if ('tree' in raw) result.tree = sanitizeArtboardTree(raw.tree)
  if ('located' in raw) {
    const located: Record<string, ArtboardLocated> = Object.create(null)
    for (const [path, entry] of Object.entries(record(raw.located) ?? {}).slice(0, 300)) {
      const item = record(entry)
      const box = item ? rect(item.rect) : null
      const tagName = item ? tag(item.tag) : null
      if (PATH.test(path) && path.length <= LIMITS.path && box && tagName) {
        located[path] = { tag: tagName, rect: box }
      }
    }
    result.located = located
  }
  if ('textStyles' in raw && Array.isArray(raw.textStyles)) {
    result.textStyles = raw.textStyles.slice(0, TEXT_STYLE_IDS.length).flatMap((entry) => {
      const item = record(entry)
      const id = TEXT_STYLE_IDS.find((value) => value === item?.id)
      return item && id ? [{ id, declarations: declarations(item.declarations) }] : []
    })
  }
  if ('corners' in raw && Array.isArray(raw.corners)) {
    result.corners = sanitizeCorners(raw.corners)
  }
  if ('measure' in raw) {
    const item = record(raw.measure)
    const parent = record(item?.parent)
    const parentRect = parent ? rect(parent.rect) : null
    const natural = record(item?.natural)
    const naturalWidth = natural ? finite(natural.width, 0) : null
    const naturalHeight = natural ? finite(natural.height, 0) : null
    result.measure = {
      parent: parent && parentRect ? { rect: parentRect, display: text(parent.display, 40) } : null,
      siblings: Array.isArray(item?.siblings)
        ? item.siblings.slice(0, 40).flatMap((entry) => {
            const box = rect(entry)
            return box ? [box] : []
          })
        : [],
      natural:
        naturalWidth && naturalHeight ? { width: naturalWidth, height: naturalHeight } : null,
    }
  }
  if ('snapshot' in raw) {
    const item = record(raw.snapshot)
    const width = item ? finite(item.width, 0) : null
    const height = item ? finite(item.height, 0) : null
    const viewportWidth = item ? finite(item.viewportWidth, 0) : null
    const viewportHeight = item ? finite(item.viewportHeight, 0) : null
    if (item && typeof item.html === 'string' && item.html.length <= maxHtml && width && height) {
      result.snapshot = {
        html: item.html,
        width,
        height,
        viewportWidth: Math.max(width, viewportWidth ?? width),
        viewportHeight: viewportHeight || height,
      }
    }
  }
  if ('thumbnail' in raw) {
    const item = record(raw.thumbnail)
    const blob = item?.blob
    // Out of range refuses the whole thumbnail: clamping would accept sizes that do not describe
    // the Blob.
    const width = item ? inRange(item.width, 3200) : null
    const height = item ? inRange(item.height, 16_000) : null
    const pageWidth = item ? inRange(item.pageWidth, COORDINATE_LIMIT) : null
    const pageHeight = item ? inRange(item.pageHeight, COORDINATE_LIMIT) : null
    if (
      typeof Blob !== 'undefined' &&
      blob instanceof Blob &&
      THUMBNAIL_TYPES.includes(blob.type) &&
      blob.size > 0 &&
      blob.size <= THUMBNAIL_MAX_BYTES &&
      width &&
      height &&
      pageWidth &&
      pageHeight
    ) {
      const fullHeight = inRange(item?.fullHeight, COORDINATE_LIMIT)
      result.thumbnail = {
        blob,
        width,
        height,
        pageWidth,
        pageHeight,
        ...(fullHeight && fullHeight >= pageHeight ? { fullHeight } : {}),
        ...(typeof item?.settled === 'boolean' ? { settled: item.settled } : {}),
        ...(item?.lacks === true ? { lacks: true } : {}),
      }
    }
  }
  if ('motion' in raw) {
    const item = record(raw.motion)
    const count = finite(item?.count, 0)
    const duration = finite(item?.duration, 0, MOTION_MAX_MS)
    const time = finite(item?.time, 0, MOTION_MAX_MS)
    if (item && count !== null && duration !== null && time !== null) {
      result.motion = {
        count,
        duration,
        infinite: item.infinite === true,
        time,
        playing: item.playing === true,
        end: finite(item.end, 0, MOTION_MAX_MS) ?? 0,
        loop: finite(item.loop, 0, MOTION_MAX_MS) ?? 0,
        loopStart: finite(item.loopStart, 0, MOTION_MAX_MS) ?? 0,
      }
    }
  }
  if ('exportSnapshot' in raw) {
    const snapshot = sanitizeExportSnapshot(raw.exportSnapshot)
    if (snapshot) result.exportSnapshot = snapshot
    else return { ok: false, error: 'invalid' }
  }
  if ('variables' in raw) {
    const variables = declarations(raw.variables, /^--[a-zA-Z0-9_-]+$/)
    result.variables = Object.fromEntries(Object.entries(variables).slice(0, LIMITS.variableCount))
  }
  return result
}

function dropPosition(value: unknown): ArtboardDropPosition | null {
  return value === 'before' || value === 'after' || value === 'inside' ? value : null
}

/**
 * Bridge message, validated and rebuilt. `null` = discard (unknown shape or a bad required
 * field). Checking who sent it (`event.source`, `event.origin`) is up to the listener;
 * {@link ArtboardChannel} does both.
 */
export function sanitizeArtboardEvent(
  data: unknown,
  options: SanitizeOptions = {},
): ArtboardEvent | null {
  const raw = record(data)
  if (!raw || typeof raw[EVENT_KEY] !== 'string') return null
  const type = raw[EVENT_KEY]
  switch (type) {
    case 'ready':
    case 'size': {
      const height = finite(raw.height, 0)
      return height === null ? null : { type, height }
    }
    case 'painted':
      return { type: 'painted', opaque: raw.opaque === true }
    case 'hover':
      return { type: 'hover', node: sanitizeHover(raw.node) }
    case 'select':
      return { type: 'select', node: sanitizeArtboardNode(raw.node) }
    case 'insertAt': {
      const targetId = nodeId(raw.targetId)
      const position = dropPosition(raw.position)
      return targetId && position
        ? { type: 'insertAt', targetId, position, keep: raw.keep === true }
        : null
    }
    case 'comment': {
      const node = sanitizeArtboardNode(raw.node)
      return node ? { type: 'comment', node } : null
    }
    case 'dblclick': {
      const id = nodeId(raw.nodeId)
      return id ? { type: 'dblclick', nodeId: id } : null
    }
    case 'previewAction': {
      const id = nodeId(raw.nodeId)
      const action =
        typeof raw.action === 'string' && /^[a-z-]{1,40}$/.test(raw.action) ? raw.action : null
      return id && action ? { type: 'previewAction', nodeId: id, action } : null
    }
    case 'typed': {
      const typed = text(raw.text, 4)
      return typed ? { type: 'typed', text: typed } : null
    }
    case 'key':
      // An unknown phase does not become "pressed": the message is dropped.
      if (raw.phase !== 'up' && raw.phase !== 'down') return null
      return {
        type: 'key',
        phase: raw.phase,
        key: text(raw.key, LIMITS.key),
        code: text(raw.code, LIMITS.key),
        meta: raw.meta === true,
        ctrl: raw.ctrl === true,
        shift: raw.shift === true,
        alt: raw.alt === true,
      }
    case 'wheel': {
      const deltaX = finite(raw.deltaX, -10_000, 10_000)
      const deltaY = finite(raw.deltaY, -10_000, 10_000)
      const x = finite(raw.x)
      const y = finite(raw.y)
      if (deltaX === null || deltaY === null || x === null || y === null) return null
      // 0 = pixels, 1 = lines, 2 = pages (`WheelEvent.deltaMode`); anything else is not pixels.
      if (raw.deltaMode !== 0 && raw.deltaMode !== 1 && raw.deltaMode !== 2) return null
      return {
        type: 'wheel',
        deltaX,
        deltaY,
        deltaMode: raw.deltaMode,
        zoom: raw.zoom === true,
        shift: raw.shift === true,
        x,
        y,
      }
    }
    case 'rects':
      return { type: 'rects', selected: rect(raw.selected), hovered: rect(raw.hovered) }
    case 'scroll': {
      const y = finite(raw.y, 0)
      return y === null ? null : { type: 'scroll', y }
    }
    case 'drag':
      if (raw.kind !== 'box' && raw.kind !== 'line') return null
      return {
        type: 'drag',
        indicator: rect(raw.indicator),
        kind: raw.kind,
        guides: Array.isArray(raw.guides)
          ? raw.guides.slice(0, 4).flatMap((entry) => {
              const box = rect(entry)
              return box ? [box] : []
            })
          : [],
      }
    case 'freeDrop': {
      const id = nodeId(raw.nodeId)
      const values = record(raw.declarations)
      if (!id || !values) return null
      const position = values.position
      const left = values.left
      const top = values.top
      // Only what the bridge sends: a known `position` and two px values.
      if (
        (position !== 'relative' && position !== 'absolute' && position !== 'sticky') ||
        typeof left !== 'string' ||
        typeof top !== 'string' ||
        !/^-?\d{1,6}px$/.test(left) ||
        !/^-?\d{1,6}px$/.test(top)
      ) {
        return null
      }
      return { type: 'freeDrop', nodeId: id, declarations: { position, left, top } }
    }
    case 'drop': {
      const id = nodeId(raw.nodeId)
      const targetId = nodeId(raw.targetId)
      const position = dropPosition(raw.position)
      return id && targetId && position && id !== targetId
        ? { type: 'drop', nodeId: id, targetId, position }
        : null
    }
    case 'result':
      return typeof raw.id === 'string' && raw.id.length <= 64
        ? {
            type: 'result',
            id: raw.id,
            result: sanitizeResult(raw, options.maxHtmlBytes ?? DEFAULT_MAX_HTML_BYTES),
          }
        : null
    default:
      return null
  }
}
