// What the Studio tells the host about what the person points the agent at: the item's fields
// and its note already rendered (`contextNote`), so a host without the core can attach it as is.
import { type ContextItem, contextNote, elementAt } from 'canvas4agents/agent'
import type { CanvasKeyInput } from 'canvas4agents/react'
import type { StudioOutMessage } from '../api.js'

/** The selected element's HTML a selection message carries. */
const SELECTION_HTML_LIMIT = 4000

/** Where an artboard is, as the notes name it. */
export type NotePlace = {
  /** The project's key, for the host's index. */
  projectKey: string
  projectName: string
  fileName: string
  /** The artboard id the agent's tools take (`<file slug>:<id>`). */
  artboard: string
  name: string
}

/** A note message: an item the person points the agent at. */
export type NoteMessage = Extract<
  StudioOutMessage,
  { type: 'selection' | 'element' | 'artboard' | 'comment' | 'choice' | 'move' }
>

/** A message for the host with the item's fields, the project and the rendered note. */
export function noteMessage(item: ContextItem, place: NotePlace): NoteMessage {
  return {
    ...item,
    type: item.type as NoteMessage['type'],
    project: place.projectKey,
    canvas: place.projectName,
    note: contextNote(item),
  }
}

export function placeItem(place: NotePlace) {
  return {
    artboard: place.artboard,
    name: place.name,
    file: place.fileName,
    project: place.projectName,
  }
}

/** A comment (or a reply's `text`) on an artboard as a `comment` item. */
export function commentItem(
  place: NotePlace,
  comment: { id: string; path: string; target: { tag: string; text: string } },
  text: string,
): ContextItem {
  return {
    type: 'comment',
    ...placeItem(place),
    commentId: comment.id,
    message: text,
    nodeId: comment.path,
    tag: comment.target.tag,
    text: comment.target.text,
  }
}

/** The element at `path` of an artboard as an `element` item. */
export function elementItem(
  place: NotePlace,
  html: string,
  node: { path: string; tag: string },
): ContextItem {
  const element = elementAt(html, node.path, SELECTION_HTML_LIMIT)
  return {
    type: 'element',
    ...placeItem(place),
    nodeId: node.path,
    tag: node.tag,
    selector: element?.selector ?? node.tag,
    html: element?.html ?? '',
  }
}

/** The canvas key input a host's zoom message stands for (`editor.handleKey`). */
export function zoomKey(action: unknown): CanvasKeyInput | undefined {
  const base = { meta: false, ctrl: false, shift: false, alt: false, phase: 'down' as const }
  if (action === 'in') return { ...base, key: '=', code: 'Equal', meta: true }
  if (action === 'out') return { ...base, key: '-', code: 'Minus', meta: true }
  if (action === 'reset') return { ...base, key: ')', code: 'Digit0', shift: true }
  if (action === 'fit') return { ...base, key: '!', code: 'Digit1', shift: true }
  return undefined
}

export function isTextField(element: EventTarget | null): boolean {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true
  if (element instanceof HTMLInputElement)
    return !/^(button|checkbox|radio|range|submit|reset|color|file)$/.test(element.type)
  return element instanceof HTMLElement && element.isContentEditable
}
