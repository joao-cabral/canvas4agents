/**
 * Undo/redo for an HTML document, stored as diffs.
 *
 * Every step is kept as a diff against its neighbour (the step right above it on the stack, or
 * the current HTML for the top one): `start` equal characters at the beginning, `end` equal
 * characters at the end and `text` in between. For a point edit (a color, a text, an attribute)
 * the common prefix and suffix are almost the whole document, so a step drops from the full
 * document (~170 KB on a typical landing page) to a few hundred bytes. Two changes far apart (the
 * mobile `<style>` in the `<head>` and an element in the `<body>`) keep everything between them:
 * at most the document, never more than a full copy would.
 */
export type HistoryStep = { start: number; end: number; text: string }

export type DocumentHistory = {
  /** The newest HTML. */
  current: string
  /** Oldest first; the last item is the next one to undo. */
  undo: HistoryStep[]
  /** The last item is the next one to redo. */
  redo: HistoryStep[]
}

export type HistoryOptions = {
  /** Steps kept on each side (undo and redo). Default: 50. */
  limit?: number
  /**
   * Memory ceiling for undo + redo together, in bytes. With diffs it is rarely reached; it bounds
   * a run of full rewrites (a code editor, an agent regenerating the page), where each step still
   * costs the whole document. Default: 20 MB.
   */
  maxBytes?: number
}

const DEFAULT_LIMIT = 50
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024

/** A fresh history whose current HTML is `html`. */
export function createHistory(html: string): DocumentHistory {
  return { current: html, undo: [], redo: [] }
}

/**
 * A copy with no link to the source string. V8 keeps a long `slice` as a reference to the whole
 * string (SlicedString) and a concatenation as a tree of its parts (ConsString): without the copy
 * every step would retain the full HTML it came from, and the diff would save nothing.
 */
function detached(text: string) {
  return text.length < 16 ? text : (JSON.parse(JSON.stringify(text)) as string)
}

function isHighSurrogate(code: number) {
  return code >= 0xd800 && code <= 0xdbff
}

function isLowSurrogate(code: number) {
  return code >= 0xdc00 && code <= 0xdfff
}

/** The step that, applied on `base`, gives back `target`. */
function diff(base: string, target: string): HistoryStep {
  const max = Math.min(base.length, target.length)
  let start = 0
  while (start < max && base.charCodeAt(start) === target.charCodeAt(start)) start++
  // Never split a surrogate pair (emoji): both halves stay on the same side.
  if (start > 0 && start < max && isHighSurrogate(base.charCodeAt(start - 1))) start--
  let end = 0
  while (
    end < max - start &&
    base.charCodeAt(base.length - 1 - end) === target.charCodeAt(target.length - 1 - end)
  ) {
    end++
  }
  if (end > 0 && end < max - start && isLowSurrogate(base.charCodeAt(base.length - end))) end--
  return { start, end, text: detached(target.slice(start, target.length - end)) }
}

function apply(base: string, step: HistoryStep) {
  return detached(base.slice(0, step.start) + step.text + base.slice(base.length - step.end))
}

/**
 * V8 stores a string as Latin-1 (1 byte per character) and only switches to 2 bytes when some
 * character is above U+00FF; the step's integers add a small fixed overhead.
 */
function bytes(step: HistoryStep) {
  let wide = false
  for (let i = 0; i < step.text.length; i++) {
    if (step.text.charCodeAt(i) > 0xff) {
      wide = true
      break
    }
  }
  return step.text.length * (wide ? 2 : 1) + 32
}

/**
 * Trims by step count, then by the byte ceiling. The step dropped is always the one farthest from
 * the current HTML: the oldest undo or the last redo, from the side with more steps. Only that one
 * can go: each step is a diff against the one above it, and the bottom of a stack is the base of
 * no other step.
 */
function trim(history: DocumentHistory, options: HistoryOptions | undefined) {
  const limit = options?.limit ?? DEFAULT_LIMIT
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES
  if (history.undo.length > limit) history.undo = history.undo.slice(-limit)
  if (history.redo.length > limit) history.redo = history.redo.slice(-limit)
  let total = 0
  for (const step of history.undo) total += bytes(step)
  for (const step of history.redo) total += bytes(step)
  while (total > maxBytes && (history.undo.length || history.redo.length)) {
    const side = history.undo.length >= history.redo.length ? history.undo : history.redo
    const dropped = side.shift()
    if (dropped) total -= bytes(dropped)
  }
}

/** A new edit: the current HTML moves to the undo stack and the redo stack is cleared. */
export function pushHistory(history: DocumentHistory, html: string, options?: HistoryOptions) {
  history.undo = [...history.undo, diff(html, history.current)]
  history.redo = []
  history.current = html
  trim(history, options)
}

/**
 * Undoes or redoes one step. Returns the HTML that became current, or `undefined` when there is
 * no step on that side.
 */
export function stepHistory(
  history: DocumentHistory,
  direction: 'undo' | 'redo',
  options?: HistoryOptions,
): string | undefined {
  const from = direction === 'undo' ? history.undo : history.redo
  const step = from.pop()
  if (step === undefined) return undefined
  const html = apply(history.current, step)
  ;(direction === 'undo' ? history.redo : history.undo).push(diff(html, history.current))
  history.current = html
  trim(history, options)
  return html
}
