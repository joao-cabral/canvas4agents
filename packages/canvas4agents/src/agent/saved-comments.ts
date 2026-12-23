import type { LiveComment } from './live.js'

/** A comment as `canvas4agents/react` saves it (`CanvasComment`), read without trusting it. */
type SavedComment = {
  id?: unknown
  artboardId?: unknown
  path?: unknown
  target?: { tag?: unknown; text?: unknown }
  body?: unknown
  authorName?: unknown
  createdAt?: unknown
  resolvedAt?: unknown
  review?: unknown
  fromReviewLink?: unknown
  replies?: { author?: unknown; authorName?: unknown; body?: unknown }[]
}

/**
 * Comments in the live protocol's shape (what an agent reads) from what an editor saved, such as
 * a `comments.json` file, so an agent sees them with no editor open. Entries that are not
 * comments are dropped. `collection` goes on each one.
 */
export function toLiveComments(
  saved: readonly unknown[],
  options: { collection?: string } = {},
): LiveComment[] {
  return saved.flatMap((item) => {
    const comment = item as SavedComment | null
    if (!comment || typeof comment.id !== 'string' || typeof comment.artboardId !== 'string') {
      return []
    }
    return [
      {
        id: comment.id,
        documentId: comment.artboardId,
        ...(options.collection ? { collection: options.collection } : {}),
        nodeId: String(comment.path ?? ''),
        target: {
          tag: String(comment.target?.tag ?? ''),
          text: String(comment.target?.text ?? ''),
        },
        body: String(comment.body ?? ''),
        authorName: typeof comment.authorName === 'string' ? comment.authorName : null,
        createdAt: String(comment.createdAt ?? ''),
        resolved: Boolean(comment.resolvedAt),
        ...(comment.review || comment.fromReviewLink ? { fromReviewLink: true } : {}),
        replies: (Array.isArray(comment.replies) ? comment.replies : []).map((reply) => ({
          author: reply?.author === 'assistant' ? ('assistant' as const) : ('user' as const),
          authorName: typeof reply?.authorName === 'string' ? reply.authorName : null,
          body: String(reply?.body ?? ''),
        })),
      },
    ]
  })
}

/**
 * Saved comments (`CanvasComment[]`) with the assistant's reply added to one, as the editor adds
 * it; `undefined` when none has that id.
 */
export function replySavedComment(
  saved: readonly unknown[],
  commentId: string,
  body: string,
  now: Date = new Date(),
): unknown[] | undefined {
  let found = false
  const next = saved.map((item) => {
    const comment = item as (SavedComment & Record<string, unknown>) | null
    if (found || !comment || comment.id !== commentId) return item
    found = true
    const replies = Array.isArray(comment.replies) ? comment.replies : []
    return {
      ...comment,
      replies: [
        ...replies,
        {
          id: replyId(),
          author: 'assistant',
          authorName: null,
          body,
          createdAt: now.toISOString(),
        },
      ],
    }
  })
  return found ? next : undefined
}

const replyId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36)}`
