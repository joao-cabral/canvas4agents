// What a person reads next to an artboard: a caption (what a proposal changes), and which artboard
// is the current one, the design that proposals start from (`basedOn`).

/** Longest caption of an artboard. */
export const CAPTION_LIMIT = 280

/** A caption as kept: one line, at most {@link CAPTION_LIMIT} characters; none when empty. */
export function cleanCaption(caption: unknown): string | undefined {
  if (typeof caption !== 'string') return undefined
  return caption.replace(/\s+/g, ' ').trim().slice(0, CAPTION_LIMIT).trim() || undefined
}
