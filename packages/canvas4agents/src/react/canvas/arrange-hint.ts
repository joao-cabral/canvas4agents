// "Drag to move" on an artboard's name, the first few times the pointer rests on it: how many
// times it showed is kept in `localStorage`, when the page may use it (in a sandboxed frame the
// access itself may throw; then it counts for this page only).

/** How many times the hint shows. */
export const ARRANGE_HINT_LIMIT = 3

const KEY = 'canvas4agents:arrange-hint'

let fallback = 0

function storage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

/** How many times the hint showed. */
export function arrangeHintCount(): number {
  try {
    const saved = Number(storage()?.getItem(KEY))
    return Math.max(fallback, Number.isFinite(saved) ? saved : 0)
  } catch {
    return fallback
  }
}

/** Saves `count` (capped at the limit) and returns it. */
export function saveArrangeHintCount(count: number): number {
  const next = Math.min(ARRANGE_HINT_LIMIT, Math.max(0, count))
  fallback = next
  try {
    storage()?.setItem(KEY, String(next))
  } catch {}
  return next
}
