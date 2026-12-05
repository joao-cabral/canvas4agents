import { expect, test } from 'vitest'
import { createHistory, type DocumentHistory, pushHistory, stepHistory } from './history.js'

const MB = 1024 * 1024
/** Undo + redo of one document fit in 20 MB. */
const CAP = 20 * MB

/** A whole page replaced, 3 MB (Latin-1, 1 byte per character), one per letter. */
function page(letter: string) {
  return letter.repeat(3 * MB)
}

/** Letter of the step; empty HTML would break the count instead of becoming '' and passing. */
function firstLetter(html: string) {
  const letter = html[0]
  if (!letter) throw new Error('step without HTML')
  return letter
}

function heldBytes(history: DocumentHistory) {
  return [...history.undo, ...history.redo].reduce((sum, step) => sum + step.text.length, 0)
}

test('undo and redo of big pages stay under the cap without losing the nearest steps', () => {
  const history = createHistory(page('A'))
  const letters = 'BCDEFGHIJKL'.split('')
  for (const letter of letters) pushHistory(history, page(letter))

  expect(heldBytes(history)).toBeLessThanOrEqual(CAP)
  // 6 steps of 3 MB fit: the newest (F…K), without A..E.
  expect(history.undo).toHaveLength(6)

  const undone: string[] = []
  for (let html = stepHistory(history, 'undo'); html; html = stepHistory(history, 'undo')) {
    expect(heldBytes(history)).toBeLessThanOrEqual(CAP)
    undone.push(firstLetter(html))
  }
  expect(undone).toEqual(['K', 'J', 'I', 'H', 'G', 'F'])
  // Redo has a cap too and comes back in order: G first, L last.
  const redone: string[] = []
  for (let html = stepHistory(history, 'redo'); html; html = stepHistory(history, 'redo')) {
    redone.push(firstLetter(html))
  }
  expect(redone).toEqual(['G', 'H', 'I', 'J', 'K', 'L'])
})

// Each step is a diff against its neighbour: an index bug would return almost the same HTML, which
// an undo would save without anyone noticing.
test('point edits keep only the changed span and undo and redo exactly', () => {
  const head = `<!DOCTYPE html><html><head><style>${'.a{color:red}'.repeat(5000)}</style></head><body>`
  const versions = [`${head}<p>hello</p><p>end</p></body></html>`]
  const edits = [
    (html: string) => html.replace('hello', 'hello world'),
    (html: string) => html.replace('<p>end</p>', ''),
    (html: string) => html.replace('<body>', '<body><h1>Title 👋</h1>'),
    (html: string) => html.replace('👋', '😀'),
    (html: string) => `${html}<!-- end -->`,
    (html: string) => html.slice(1),
  ]
  const history = createHistory(versions[0] ?? '')
  for (const edit of edits) {
    const next = edit(history.current)
    versions.push(next)
    pushHistory(history, next)
  }
  // The document is ~65 KB; the six steps together, a few dozen characters.
  expect(heldBytes(history)).toBeLessThan(100)

  for (let i = versions.length - 2; i >= 0; i--)
    expect(stepHistory(history, 'undo')).toBe(versions[i])
  expect(stepHistory(history, 'undo')).toBeUndefined()
  for (let i = 1; i < versions.length; i++) expect(stepHistory(history, 'redo')).toBe(versions[i])
  expect(stepHistory(history, 'redo')).toBeUndefined()
  // An emoji replaced by a neighbour sharing the first half of the pair: no step splits the pair.
  for (const step of history.undo)
    expect(step.text).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/)
})
