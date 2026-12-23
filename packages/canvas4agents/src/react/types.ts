import type { Platform } from '../agent/screens.js'
import type {
  ArtboardDropPosition,
  ArtboardNode,
  ArtboardSnapshot,
  ArtboardStyleScope,
  ArtboardTextStyle,
} from '../protocol.js'

/** Screen an artboard is shown at. One for the whole canvas, switched in the zoom menu. */
export type CanvasViewport = 'desktop' | 'mobile'

/** An artboard (one HTML document) on the canvas. */
export type CanvasArtboard = {
  /** Stable id, unique on this canvas. */
  id: string
  /** Name shown above the artboard and in the layers panel. */
  name: string
  html: string
  /** Desktop width in px. Default 1280. Mobile always uses {@link MOBILE_WIDTH}. */
  width?: number
  /** Fixed height in px; without it the artboard grows with its content. */
  height?: number
  /** Variations made together (an agent's proposals) share a group: "Keep this" keeps one of them. */
  group?: string
  /**
   * Its row: the canvas shows rows top to bottom, in the order their first artboard comes, with
   * columns that line up across rows. Without it, the unnamed row (all of them: one row).
   */
  row?: string
  /** The column (1-based) it is anchored to in its row, when not right after the previous one. */
  column?: number
  /** A sentence or two shown under the name: what this proposal changes. */
  caption?: string
  /** Id of the artboard it is a proposal for: that one is marked as the current design. */
  basedOn?: string
  /** The platform it is drawn for: the canvas draws its device around it. */
  platform?: Platform
  /** The screen's name, shared by its versions for other platforms: the canvas frames them. */
  screen?: string
  /** The version (`contentVersion`) it had when they last agreed; another one: it changed. */
  synced?: string
  /** The changed versions it is up to date with, by id. */
  matches?: Readonly<Record<string, string>>
}

export type ArtboardStyleOptions = {
  scope?: ArtboardStyleScope
  /** Changes the DOM without an undo step (a drag in progress). */
  preview?: boolean
  /** Style sheet for a font family the page does not load yet. */
  fontHref?: string
}

/**
 * Commands of one open artboard. Every change goes through the bridge, comes back as clean HTML,
 * becomes one undo step of that artboard and is reported through `onChange`. They resolve `false`
 * when the bridge refuses (node gone, invalid value) or the canvas is read-only.
 */
export type ArtboardCommands = {
  /** `null` removes a declaration; a trailing `!important` is kept. */
  applyStyle: (
    nodeId: string,
    declarations: Record<string, string | null>,
    options?: ArtboardStyleOptions,
  ) => Promise<boolean>
  setText: (nodeId: string, text: string) => Promise<boolean>
  /** `null` removes. The bridge refuses `on*`, `javascript:` URLs and its own attributes. */
  setAttribute: (nodeId: string, name: string, value: string | null) => Promise<boolean>
  /** Several attributes in one undo step; `null` removes. */
  setAttributes: (nodeId: string, attributes: Record<string, string | null>) => Promise<boolean>
  /** `--*` variables declared on `:root`/`html`, with their current values. */
  getRootVariables: () => Promise<Record<string, string>>
  /** Standalone document of the element; `null` when it is gone or too large. */
  snapshot: (nodeId: string) => Promise<ArtboardSnapshot | null>
  /** Writes on the `<html>` style, which beats the `:root` rule. */
  setRootVariable: (
    name: string,
    value: string,
    options?: { preview?: boolean },
  ) => Promise<boolean>
  /** Typography of the page's headings, paragraph and call-to-action. */
  textStyles: () => Promise<ArtboardTextStyle[]>
  /** Describes the element at `path` (`''` = `<body>`) without changing the selection. */
  inspect: (path: string) => Promise<ArtboardNode | null>
  select: (nodeId: string | null) => Promise<boolean>
  editText: (nodeId: string) => Promise<boolean>
  setHidden: (nodeId: string, hidden: boolean) => Promise<boolean>
  remove: (nodeId: string) => Promise<boolean>
  duplicate: (nodeId: string) => Promise<boolean>
  move: (
    nodeId: string,
    to: { direction: 'up' | 'down' } | { targetId: string; position: ArtboardDropPosition },
  ) => Promise<boolean>
  /** Replaces the whole element with other HTML. */
  replace: (nodeId: string, html: string) => Promise<boolean>
  undo: () => void
  redo: () => void
}

/** What the person looking may do with a comment. Left out, it is allowed. */
export type CanvasCommentAccess = { edit?: boolean; resolve?: boolean; remove?: boolean }

/** A comment pinned to an element of an artboard. */
export type CanvasComment = {
  id: string
  artboardId: string
  /** Element path from `<body>` (see `ArtboardNode.path`). */
  path: string
  /** What the element was when commented: finds it again if the path moved. */
  target: { tag: string; label: string; text: string }
  body: string
  authorName: string | null
  /** The author's photo; without it, or when it does not load, their initials. */
  authorAvatarUrl?: string | null
  /** For comments of several people: hides the actions this person cannot take. */
  access?: CanvasCommentAccess
  /**
   * It comes from an active review link, whose service keeps it; `resolved` is what the service
   * last said, so a resolve made here is told from one made there.
   */
  review?: { resolved: boolean }
  /** It came from a review link that is no longer shared. */
  fromReviewLink?: boolean
  /** ISO date. */
  createdAt: string
  resolvedAt: string | null
  /** Sent to the assistant (the composer's "Send to …"). */
  sentToAssistant?: boolean
  replies?: CanvasCommentReply[]
}

export type CanvasCommentReply = {
  id: string
  /** `assistant` = written by the agent: its pin becomes double (author + assistant). */
  author: 'user' | 'assistant'
  authorName: string | null
  authorAvatarUrl?: string | null
  body: string
  createdAt: string
  sentToAssistant?: boolean
  /** The id it had here before a review link took it. */
  sentFrom?: string
}

/** What a new comment needs; the adapter fills the id, dates and author. */
export type CanvasNewComment = {
  artboardId: string
  path: string
  target: CanvasComment['target']
  body: string
  sentToAssistant?: boolean
}

/**
 * Where comments live. Every call may be async; a rejected promise keeps the composer open.
 * `useLocalComments` gives an in-memory adapter.
 */
export type CanvasCommentsAdapter = {
  comments: readonly CanvasComment[]
  add: (draft: CanvasNewComment) => Promise<CanvasComment | undefined> | CanvasComment | undefined
  reply: (
    commentId: string,
    reply: { body: string; sentToAssistant?: boolean },
  ) => Promise<unknown> | unknown
  edit: (commentId: string, body: string) => Promise<unknown> | unknown
  resolve: (commentId: string, resolved: boolean) => Promise<unknown> | unknown
  remove: (commentId: string) => Promise<unknown> | unknown
}
