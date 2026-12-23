// What the user points the agent at from the canvas (an artboard, an element, a component, a
// comment, a kept proposal, an artboard moved by hand), as a short note for the agent's chat: a title for the attachment and
// a text that names the artboard and says which tools to use with it.
import { ELEMENT_HTML_LIMIT } from './element.js'

const TEXT_LIMIT = 2000

/** Where the item is. `artboard` is the id the tools take (qualified by file when there are files). */
type ContextPlace = {
  artboard: string
  /** The artboard's name; default its id. */
  name?: string
  /** The canvas file's name, when the project has several. */
  file?: string
  project?: string
}

export type ContextItem =
  | (ContextPlace & { type: 'artboard' })
  | (ContextPlace & {
      type: 'element'
      nodeId: string
      tag: string
      selector?: string
      html?: string
    })
  | (ContextPlace & { type: 'component'; component: string; variant?: string; html?: string })
  | (ContextPlace & {
      type: 'comment'
      commentId: string
      message: string
      nodeId?: string
      tag?: string
      /** The commented element's text. */
      text?: string
    })
  | (ContextPlace & {
      type: 'choice'
      /** The group of proposals the kept one came from. */
      group: string
      /** Names of the proposals deleted with the choice. */
      removed?: readonly string[]
      /** Name of the current design, when the kept proposal replaced it (it was deleted too). */
      replaced?: string
    })
  | (ContextPlace & {
      type: 'move'
      /** Where it is now, such as `row 2 "Mobile", column 1`. */
      place?: string
    })

/** The tool names the note mentions. Default: the `canvas_*` names. */
export type ContextTools = {
  read: string
  describe: string
  apply: string
  components: string
  replyComment: string
}

export const DEFAULT_CONTEXT_TOOLS: ContextTools = {
  read: 'canvas_read',
  describe: 'canvas_describe',
  apply: 'canvas_apply',
  components: 'canvas_components',
  replyComment: 'canvas_reply_comment',
}

export type ContextNote = { title: string; text: string }

const str = (value: unknown, limit = TEXT_LIMIT) =>
  String(value === null || value === undefined ? '' : value).slice(0, limit)

/** The note for an item, or `undefined` when it lacks what the note needs. */
export function contextNote(
  item: ContextItem,
  options: { tools?: Partial<ContextTools>; canvasName?: string } = {},
): ContextNote | undefined {
  const tools = { ...DEFAULT_CONTEXT_TOOLS, ...options.tools }
  const artboard = str(item.artboard, 200)
  if (!artboard) return undefined
  const name = str(item.name, 200) || artboard
  const file = str(item.file, 200)
  const canvas = options.canvasName ?? 'the canvas4agents canvas'
  const where = `artboard "${name}" (id ${artboard})${file ? ` in the file "${file}"` : ''} of ${canvas}`
  const readIt = `read it with ${tools.describe} or ${tools.read} before changing it`
  switch (item.type) {
    case 'artboard':
      return {
        title: `Artboard ${name}`,
        text: `The user points at ${where}. ${capitalize(readIt)}.`,
      }
    case 'element': {
      if (item.nodeId === undefined || !item.tag) return undefined
      const selector = str(item.selector, 300)
      return {
        title: `${name}: ${selector || item.tag}`,
        text:
          `Selected in ${where}: element nodeId "${str(item.nodeId, 200)}"` +
          (selector ? ` (\`${selector}\`)` : '') +
          `. Pass the nodeId to ${tools.apply} after reading the current version.` +
          (item.html ? `\n\n${str(item.html, ELEMENT_HTML_LIMIT)}` : ''),
      }
    }
    case 'component': {
      if (!item.component) return undefined
      const component = str(item.component, 80)
      const variant = str(item.variant, 80) || 'default'
      return {
        title: `Component ${component}${variant === 'default' ? '' : ` (${variant})`}`,
        text:
          `The user points at the project component "${component}", variant "${variant}", ` +
          `defined in ${where}. Reuse it as written, keeping its data-component mark; ` +
          `${tools.components} lists every component.` +
          (item.html ? ` Reference HTML:\n\n${str(item.html, ELEMENT_HTML_LIMIT)}` : ''),
      }
    }
    case 'comment': {
      if (!item.message) return undefined
      const target = str(item.text, 200)
      const on =
        item.nodeId !== undefined
          ? `, on the <${str(item.tag, 40) || 'element'}> element with nodeId "${str(item.nodeId, 200)}"` +
            (target ? ` ("${target}")` : '')
          : ''
      return {
        title: `Comment on ${name}`,
        text:
          `Comment ${str(item.commentId, 100)} on ${where}${on}:\n\n${str(item.message)}\n\n` +
          `Answer it with ${tools.replyComment} once it is done.`,
      }
    }
    case 'choice': {
      if (!item.group) return undefined
      const removed = (item.removed ?? []).slice(0, 10).map((entry) => str(entry, 200))
      return {
        title: `Kept ${name}`,
        text:
          `The user kept the proposal ${where}, from the group "${str(item.group, 200)}"` +
          (removed.length
            ? `; the other ${removed.length === 1 ? 'proposal' : 'proposals'} (${removed.join(', ')}) ${removed.length === 1 ? 'was' : 'were'} deleted`
            : '') +
          (item.replaced
            ? `. It replaces the design it started from (${str(item.replaced, 200)}), deleted too`
            : '') +
          `. Continue from this one: ${readIt}.`,
      }
    }
    case 'move': {
      const place = str(item.place, 200)
      return {
        title: `Moved ${name}`,
        text:
          `The user moved ${where} by hand${place ? `: it is now in ${place}` : ''}. ` +
          `The layout changed: before arranging artboards, get the new layoutVersion with ${tools.describe} without an id.`,
      }
    }
    default:
      return undefined
  }
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
