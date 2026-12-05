/**
 * Checks URLs typed into an editor before they go into the artboard. No `javascript:`, no
 * `data:` and no `//host` (protocol-relative); anything else that does not match is refused and
 * the field should fall back to its current value. Your server should sanitize again on save:
 * this only keeps bad URLs out of the canvas.
 *
 * A site path is `/` followed by something that is not another slash. Browsers read `\` as `/`
 * in http(s) URLs, so `/\evil.com` is protocol-relative too (`//evil.com`) and is refused.
 */
const RULES = {
  /** `href` of a link or button: anchor, path, http(s), `mailto:`, `tel:`. */
  link: /^(?:#|\/(?![/\\])|https?:\/\/|mailto:|tel:)/i,
  /** `src` of an image: http(s) only. */
  image: /^https?:\/\//i,
  /** Where to send the visitor (a redirect target): http(s) or a site path. */
  redirect: /^(?:https?:\/\/|\/(?![/\\]))/i,
} as const

export type SafeUrlKind = keyof typeof RULES

/**
 * Empty → `null` (remove the attribute); accepted → the trimmed URL; refused → `undefined`.
 */
export function safeUrl(value: string, kind: SafeUrlKind): string | null | undefined {
  const url = value.trim()
  if (!url) return null
  // Browsers drop tabs and newlines from URLs: `/<tab>/evil.com` would become `//evil.com`.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what we refuse.
  if (/[\u0000-\u001f\u007f]/.test(url)) return undefined
  return RULES[kind].test(url) ? url : undefined
}
