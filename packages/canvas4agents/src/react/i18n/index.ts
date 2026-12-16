import { type CanvasDictionary, canvasEn } from './en.js'
import { canvasEs } from './es.js'
import { canvasPt } from './pt.js'

export type { CanvasDictionary }

/** Texts the components receive (`copy`): a dictionary with `{{name}}` already filled. */
export type CanvasCopy = CanvasDictionary

export type CanvasLocale = 'en' | 'pt' | 'es'

const DICTIONARIES: Record<CanvasLocale, CanvasDictionary> = {
  en: canvasEn,
  pt: canvasPt,
  es: canvasEs,
}

function interpolateName<T>(value: T, name: string): T
function interpolateName(value: unknown, name: string): unknown {
  if (typeof value === 'string') return value.replaceAll('{{name}}', name)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, interpolateName(entry, name)]),
    )
  }
  return value
}

/**
 * Copy for the canvas components in `locale` (default English). `assistantName` fills the
 * "Ask …" and "Send to …" texts. `overrides` replaces top-level sections or keys.
 *
 * ```ts
 * const copy = createCanvasCopy('pt', { assistantName: 'Claude' })
 * ```
 */
export function createCanvasCopy(
  locale: CanvasLocale = 'en',
  {
    assistantName = 'AI',
    overrides,
  }: { assistantName?: string; overrides?: Partial<CanvasDictionary> } = {},
): CanvasCopy {
  const base = DICTIONARIES[locale] ?? canvasEn
  return interpolateName({ ...base, ...overrides }, assistantName)
}
