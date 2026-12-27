import { memo, type ReactNode } from 'react'
import type { CanvasCamera } from './camera.js'
import { onScreen } from './residency.js'

/**
 * Screen px a header may take above its item (the name, the caption's two lines, the wrapped
 * actions, a screen's bar) and past its right side (an item narrower than its name). A larger
 * number only draws an item a little before it shows.
 */
const HEADER_REACH = 240
/** World px around an item: its device, or the room in a screen's frame. */
const EDGE = 32

export type WorldPlace = { left: number; top: number; width: number; height: number }

export type WorldItemProps<Item extends WorldPlace> = {
  item: Item
  camera: CanvasCamera
  box: { width: number; height: number }
  live?: boolean
  /** Has boxes that are measured against the canvas (a selection, pins): drawn on every move. */
  follow?: boolean
  /** Draws the item. A new function draws every item again. */
  render: (item: Item, zoom: number, live: boolean) => ReactNode
}

/** Whether what was drawn for `drawn` still serves for `next`. */
export function sameWorldItem<Item extends WorldPlace>(
  drawn: Readonly<WorldItemProps<Item>>,
  next: Readonly<WorldItemProps<Item>>,
) {
  if (
    drawn.render !== next.render ||
    drawn.item !== next.item ||
    drawn.live !== next.live ||
    drawn.follow !== next.follow
  )
    return false
  if (next.follow) return drawn.camera === next.camera && drawn.box === next.box
  // The world's transform moves it; only the zoom changes what it draws (the headers' size).
  if (drawn.camera.zoom === next.camera.zoom) return true
  return !inView(next, drawn.camera.zoom)
}

/** Whether the item, with the headers it drew at `drawnZoom`, is on screen now. */
function inView<Item extends WorldPlace>(
  { item, camera, box }: Readonly<WorldItemProps<Item>>,
  drawnZoom: number,
) {
  // Until it is drawn again its header grows with the world.
  const reach = HEADER_REACH / Math.min(drawnZoom, camera.zoom)
  return onScreen(
    {
      id: '',
      left: item.left - EDGE,
      top: item.top - EDGE - reach,
      width: item.width + EDGE * 2 + reach,
      height: item.height + EDGE * 2 + reach,
    },
    camera,
    box,
    0,
  )
}

/**
 * Something in the canvas's world (an artboard, a screen's frame), drawn again only when it
 * changes: a pan draws none, and a zoom only the ones on screen, so the cost of a frame does not
 * grow with the artboards.
 */
export const WorldItem = memo(function WorldItem<Item extends WorldPlace>({
  item,
  camera,
  live = false,
  render,
}: WorldItemProps<Item>) {
  return render(item, camera.zoom, live)
}, sameWorldItem) as <Item extends WorldPlace>(props: WorldItemProps<Item>) => ReactNode
