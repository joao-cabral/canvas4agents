// Where the placeholders of artboards an agent is still writing go on the canvas, and what they
// say. No DOM here; draft-box.ts draws them.
import type { Draft } from '../../agent/activity.js'
import type { CanvasCamera } from '../canvas/camera.js'
import { artboardWidth, viewHeight } from '../frame/viewport.js'
import type { CanvasDictionary } from '../i18n/index.js'
import type { CanvasViewport } from '../types.js'

/** The canvas's gap between artboards (canvas/artboard-canvas.tsx). */
export const ARTBOARD_GAP = 64
const PADDING = 32
/** The fitted camera's top: room for the view bar and the artboard headers. */
const FIT_TOP = 56 + 36
const MIN_WIDTH = 240
const MAX_WIDTH = 3840

/** The preview of a draft is rendered again at most this often. */
export const PREVIEW_MS = 400
/** A placeholder stays this long after its artboard appeared, while the artboard loads. */
export const SWAP_SETTLE_MS = 450
/** A created artboard that does not appear in this time no longer waits for its placeholder. */
export const SWAP_WAIT_MS = 8000
/** A failed draft's placeholder shows why for this long, then goes. */
export const FAILED_SHOW_MS = 4000

type PresenceCopy = CanvasDictionary['presence']

/** A presence text with `{{agent}}`, `{{item}}`, `{{label}}` filled. */
export function presenceText(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match)
}

/** What the draft makes, once the input names it: the group, else the first artboard's name. */
export function draftName(draft: Draft): string | undefined {
  return draft.group ?? draft.artboards.find((artboard) => artboard.name)?.name
}

/** The cursor's label: "Creating Pricing", or "Creating a new artboard" until the name is known. */
export function creatingLabel(draft: Draft, copy: PresenceCopy): string {
  return presenceText(copy.creatingItem, { item: draftName(draft) ?? copy.aNewArtboard })
}

/** What a placeholder says after its draft ended without artboards. */
export function failureText(draft: Draft, copy: PresenceCopy, agent: string): string {
  const item = draftName(draft) ?? copy.theArtboard
  const text =
    draft.reason === 'interrupted'
      ? copy.interrupted
      : draft.reason === 'timeout'
        ? copy.timeout
        : copy.failed
  return presenceText(text, { agent, item })
}

/** Placeholders a draft shows: one per artboard in its input, and one before the input names any. */
export function slotCount(draft: Draft): number {
  return Math.max(1, draft.artboards.length)
}

export function slotWidth(width: number | undefined, viewport: CanvasViewport): number {
  const valid =
    typeof width === 'number' && width >= MIN_WIDTH && width <= MAX_WIDTH
      ? Math.round(width)
      : undefined
  return artboardWidth(valid, viewport)
}

/** A placeholder is as tall as the screen the page's `vh` units are pinned to. */
export function slotHeight(viewport: CanvasViewport): number {
  return viewHeight(viewport)
}

/** Left edges of placeholders laid out from `start` with the canvas's gap, in world px. */
export function slotLefts(start: number, widths: readonly number[]): number[] {
  let left = start
  return widths.map((width) => {
    const at = left
    left += width + ARTBOARD_GAP
    return at
  })
}

/**
 * Where the first new artboard goes: after the rightmost one, or at 0 on an empty canvas (the
 * canvas lays its artboards out in a row from 0).
 */
export function firstSlotLeft(rightmost: number | undefined): number {
  return rightmost === undefined ? 0 : rightmost + ARTBOARD_GAP
}

/**
 * The camera an empty canvas gets once artboards `worldWidth` wide arrive and the user has not
 * moved it: the canvas fits them to the view's width, at most at 100%.
 */
export function fitCamera(viewWidth: number, worldWidth: number): CanvasCamera {
  if (!viewWidth || !worldWidth) return { x: PADDING, y: FIT_TOP, zoom: 1 }
  const zoom = Math.max(0.05, Math.min(1, (viewWidth - PADDING * 2) / worldWidth))
  return { zoom, x: Math.max(PADDING, (viewWidth - worldWidth * zoom) / 2), y: FIT_TOP }
}
