import { createContext, type ReactNode, useContext, useMemo } from 'react'

/** A font the inspector offers. `href` is a style sheet that loads it (Google Fonts or other). */
export type CanvasFont = { family: string; fallback?: string; href?: string }

/** The agent that answers comments (name and optional avatar URL). */
export type CanvasAssistant = { name: string; avatarUrl?: string }

/**
 * What the canvas needs from the app and cannot know by itself. Everything is optional:
 * - `pickImage`: opens the app's media library; resolves an `https:` URL (or `undefined` when
 *   cancelled). Without it, the image fields are a plain URL input.
 * - `uploadMedia`: uploads a file the person chose; resolves its `https:` URL. Without it, there is
 *   no upload button.
 * - `pickLink`: chooses a link destination the app knows about (pages, sections); resolves the
 *   attributes to set (`null` removes one). Without it, the link field is a plain URL input.
 * - `fonts`: families offered in the inspector. Default: a short list of system fonts.
 * - `assistant`: the agent shown on its replies and in "Ask …" actions.
 * - `formatDate`: date of a comment. Default: `Intl.DateTimeFormat` short date and time.
 * - `tooltips`: tooltips on the canvas's own controls (text and shortcut, after a short delay).
 *   Default `true`; `false` leaves the browser's `title`. For the host's own buttons, call
 *   `installTooltips(document)` once instead (and pass `false` here so they do not show twice).
 * - `onTooltipChange`: a tooltip showed or hid, for hosts that must ask their window to redraw.
 * - `colorPicker`: `inline` (default) opens a panel in the page from a color swatch, with the
 *   page's own colors, a palette and a hex field; `native` opens the browser's picker.
 * - `systemColorPicker`: the inline panel's "More" button, which opens the browser's picker.
 *   Default `true`; turn it off where the native picker does not open (offscreen embeds).
 * - `colorPalette`: the inline panel's palette. Default `DEFAULT_PALETTE`.
 *
 * Artboards have an opaque origin and a CSP that only loads `https:`, `data:` and `blob:` media,
 * so pickers should return public `https:` URLs.
 */
export type CanvasHost = {
  pickImage?: (context: { current?: string }) => Promise<string | undefined>
  uploadMedia?: (file: File) => Promise<string>
  pickLink?: (context: {
    tag: string
    attributes: Readonly<Record<string, string>>
  }) => Promise<Record<string, string | null> | undefined>
  fonts?: readonly CanvasFont[]
  assistant?: CanvasAssistant
  formatDate?: (iso: string) => string
  tooltips?: boolean
  onTooltipChange?: (shown: boolean) => void
  colorPicker?: 'inline' | 'native'
  systemColorPicker?: boolean
  colorPalette?: readonly string[]
}

/** Fonts every system has (no download). */
export const DEFAULT_FONTS: readonly CanvasFont[] = [
  { family: 'system-ui', fallback: 'sans-serif' },
  { family: 'Arial', fallback: 'sans-serif' },
  { family: 'Helvetica', fallback: 'sans-serif' },
  { family: 'Verdana', fallback: 'sans-serif' },
  { family: 'Georgia', fallback: 'serif' },
  { family: 'Times New Roman', fallback: 'serif' },
  { family: 'Courier New', fallback: 'monospace' },
]

const CanvasHostContext = createContext<CanvasHost>({})

/** Provides the app adapters to every canvas component below it. */
export function CanvasHostProvider({
  pickImage,
  uploadMedia,
  pickLink,
  fonts,
  assistant,
  formatDate,
  tooltips,
  onTooltipChange,
  colorPicker,
  systemColorPicker,
  colorPalette,
  children,
}: CanvasHost & { children: ReactNode }) {
  const value = useMemo(
    () => ({
      pickImage,
      uploadMedia,
      pickLink,
      fonts,
      assistant,
      formatDate,
      tooltips,
      onTooltipChange,
      colorPicker,
      systemColorPicker,
      colorPalette,
    }),
    [
      pickImage,
      uploadMedia,
      pickLink,
      fonts,
      assistant,
      formatDate,
      tooltips,
      onTooltipChange,
      colorPicker,
      systemColorPicker,
      colorPalette,
    ],
  )
  return <CanvasHostContext.Provider value={value}>{children}</CanvasHostContext.Provider>
}

export function useCanvasHost(): CanvasHost {
  return useContext(CanvasHostContext)
}

let fallbackDate: Intl.DateTimeFormat | undefined

export function formatCommentDate(host: CanvasHost, iso: string) {
  if (host.formatDate) return host.formatDate(iso)
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  fallbackDate ??= new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' })
  return fallbackDate.format(date)
}
