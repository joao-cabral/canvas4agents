import type { StillSource } from './use-artboard-stills.js'

/** An image of an artboard as a {@link StillStore} keeps it. */
export type StoredStill = {
  /** WebP or PNG. */
  blob: Blob
  /** The part of the page it covers, from the top, in page px. */
  pageHeight: number
  /** The height of the whole page when it was drawn: the artboard's, before the page loads. */
  height: number
  /** Drawn before the page's fonts and images came: shown until a whole one replaces it. */
  partial?: boolean
}

/**
 * Where images of artboards outlive the page (a server's disk), so opening a canvas again shows
 * them at once. The key says what the image shows (content, screen, width): an image under a key
 * never goes stale (a whole one replaces a `partial` one). Losing one only costs drawing it again; both may fail, and are then ignored.
 */
export interface StillStore {
  get(key: string): Promise<StoredStill | undefined>
  put(key: string, still: StoredStill): Promise<void>
}

/** Raise it when stills are drawn differently, to have the kept ones drawn again. */
const STILL_VERSION = 2

/** The {@link StillStore} key of an image (64 hex digits); `undefined` without `crypto.subtle`. */
export async function stillKey(
  source: Pick<StillSource, 'html' | 'viewport' | 'width'>,
  imageWidth: number,
): Promise<string | undefined> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return undefined
  const text = `${STILL_VERSION}\n${source.viewport}\n${source.width ?? ''}\n${imageWidth}\n${source.html}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
