// What an agent is doing on a canvas, for an editor to show (a cursor on the element a tool works
// on, a status pill, placeholders for artboards being written): the event and draft types and the
// short labels of each tool call. The hub that streams them lives with the host.

import type { AppliedOperation, Operation } from './operations.js'
import type { DraftArtboard } from './partial-json.js'

export type AgentAction = 'create' | 'edit' | 'read' | 'look' | 'capture' | 'comments' | 'reply'

/** The element a tool works on: a path id from `describe` (`1.0.2`). */
export interface AgentTarget {
  readonly nodeId: string
}

export interface AgentEvent {
  /** Grows by one per event in this process; the stream's event id. */
  readonly id: number
  /** The project. */
  readonly project: string
  /** The canvas file the tool works on. */
  readonly file?: string
  /** The artboard id, without the file. */
  readonly artboard?: string
  readonly target?: AgentTarget
  readonly action: AgentAction
  readonly label: string
  /** Milliseconds since the epoch. */
  readonly at: number
  readonly phase: 'start' | 'end'
  /** End events: whether the call did what it was asked. */
  readonly ok?: boolean
}

export type AgentEventInput = Omit<AgentEvent, 'id' | 'at'>

/** Whether an agent turn that used this project is running, and whether the editor can stop it. */
export interface AgentStatus {
  readonly busy: boolean
  readonly canStop: boolean
}

export type ActivityMessage =
  | { readonly type: 'agent'; readonly event: AgentEvent }
  | { readonly type: 'status'; readonly status: AgentStatus }
  | { readonly type: 'draft'; readonly draft: Draft }

export type DraftState = 'writing' | 'creating' | 'created' | 'failed'
export type DraftEndReason = 'failed' | 'interrupted' | 'abandoned' | 'timeout'

/** Artboards an agent is still writing, as an editor shows them (activity message `draft`). */
export interface Draft {
  /** The tool call id. */
  readonly call: string
  /** The project. */
  readonly project: string
  /** The slug of the canvas file the artboards go to, as far as the input tells. */
  readonly file?: string
  readonly state: DraftState
  readonly group?: string
  readonly artboards: readonly DraftArtboard[]
  /** `created`: the new artboards' ids, in the order of `artboards`. */
  readonly ids?: readonly string[]
  /** `failed`: why. */
  readonly reason?: DraftEndReason
  /** Some HTML was left out (the input or an artboard is past its limit). */
  readonly truncated?: boolean
  /** Milliseconds since the epoch. */
  readonly at: number
}

const TAG_WORDS: Record<string, string> = {
  a: 'link',
  article: 'article',
  aside: 'sidebar',
  blockquote: 'quote',
  body: 'page',
  button: 'button',
  figure: 'figure',
  footer: 'footer',
  form: 'form',
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  header: 'header',
  hr: 'divider',
  img: 'image',
  input: 'field',
  label: 'label',
  li: 'list item',
  main: 'main content',
  nav: 'navigation',
  ol: 'list',
  p: 'paragraph',
  picture: 'image',
  section: 'section',
  select: 'field',
  svg: 'icon',
  table: 'table',
  textarea: 'field',
  ul: 'list',
  video: 'video',
}

/** Tags that say little about the element: a class or id in the selector names it better. */
const GENERIC = new Set(['div', 'span', 'section'])

/** A short name for an element, such as "button" or "pricing card" (from `.pricing-card`). */
export function thingOf(tag: string | undefined, selector?: string): string {
  const lower = tag?.toLowerCase()
  if (!lower || GENERIC.has(lower)) {
    const last =
      selector
        ?.trim()
        .split(/[\s>+~]+/)
        .at(-1) ?? ''
    const name = /[#.]([A-Za-z][\w-]*)/.exec(last)?.[1]
    if (name)
      return name
        .replace(/[-_]+/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
  }
  if (lower && TAG_WORDS[lower]) return TAG_WORDS[lower]
  return lower === 'div' || lower === 'span' || !lower ? 'element' : lower
}

const VERBS: Record<Operation['op'], string> = {
  replace: 'Replacing the',
  setHtml: 'Editing the',
  setText: 'Writing the',
  setAttributes: 'Editing the',
  remove: 'Removing the',
  insertBefore: 'Adding next to the',
  insertAfter: 'Adding next to the',
  prepend: 'Adding to the',
  append: 'Adding to the',
  appendCss: 'Styling',
}

/**
 * What a canvas_apply call does, in a few words: "Editing the button", "Styling Home",
 * "Writing the heading (+2)". `applied` (from a dry run or the result) gives the tags.
 */
export function editLabel(
  operations: readonly Operation[],
  applied: readonly Pick<AppliedOperation, 'tag'>[] | undefined,
  artboardName: string,
): string {
  const first = operations[0]
  if (!first) return `Editing ${artboardName}`
  const more = operations.length > 1 ? ` (+${operations.length - 1})` : ''
  if (first.op === 'appendCss') return `Styling ${artboardName}${more}`
  return `${VERBS[first.op] ?? 'Editing the'} ${thingOf(applied?.[0]?.tag, first.selector)}${more}`
}

/** The label and action of the other tools. */
export function callLabel(
  tool: 'read' | 'describe' | 'capture' | 'list' | 'components' | 'context' | 'comments' | 'reply',
  artboardName?: string,
): { action: AgentAction; label: string } {
  switch (tool) {
    case 'read':
      return { action: 'read', label: `Reading ${artboardName ?? 'the artboard'}` }
    case 'describe':
      return { action: 'look', label: `Looking at ${artboardName ?? 'the artboard'}` }
    case 'capture':
      return { action: 'capture', label: `Checking how ${artboardName ?? 'it'} looks` }
    case 'list':
      return { action: 'look', label: 'Looking at the canvas' }
    case 'components':
      return { action: 'look', label: 'Looking at the project components' }
    case 'context':
      return { action: 'look', label: 'Reading the design brief' }
    case 'comments':
      return {
        action: 'comments',
        label: artboardName ? `Reading comments on ${artboardName}` : 'Reading comments',
      }
    case 'reply':
      return { action: 'reply', label: 'Replying to a comment' }
  }
}

/** The label of a create call: the group of variations, or the one artboard's name. */
export function createLabel(group: string | undefined, names: readonly string[]): string {
  return `Creating ${group ?? names[0] ?? 'an artboard'}`
}
