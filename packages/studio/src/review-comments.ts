import type { CanvasComment, CanvasCommentReply } from 'canvas4agents/react'

/** The ids of what came from a review link start with this. */
export const REVIEW_PREFIX = 'review-'

const time = (reply: CanvasCommentReply) => Date.parse(reply.createdAt) || 0

/**
 * A comment of a review link as one page has it (`local`), over the saved one, which follows the
 * link: the page adds the replies written on it and a resolve the link does not know yet. A reply
 * already sent is not added again (`sentFrom`).
 */
export function mergeReviewComment(local: CanvasComment, saved: CanvasComment): CanvasComment {
  const replies = saved.replies ?? []
  const known = new Set(replies.flatMap((reply) => [reply.id, reply.sentFrom]))
  const added = (local.replies ?? []).filter(
    (reply) => !reply.id.startsWith(REVIEW_PREFIX) && !known.has(reply.id),
  )
  const changed = local.review && Boolean(local.resolvedAt) !== local.review.resolved
  return {
    ...saved,
    ...(changed ? { resolvedAt: local.resolvedAt } : {}),
    ...(local.sentToAssistant ? { sentToAssistant: true } : {}),
    replies: added.length ? [...replies, ...added].sort((a, b) => time(a) - time(b)) : replies,
  }
}

/**
 * The list a page saves, with the comments of review links as {@link mergeReviewComment} says. One
 * the page lacks stays (it may not have read it yet) and one that is no longer saved goes: only
 * the review page deletes them.
 */
export function keepReviewComments(
  incoming: readonly CanvasComment[],
  saved: readonly CanvasComment[],
): CanvasComment[] {
  const savedById = new Map(saved.map((comment) => [comment?.id, comment]))
  const listed = new Set(incoming.map((comment) => comment?.id))
  return [
    ...incoming.flatMap((comment) => {
      if (!comment?.review) return [comment]
      const before = savedById.get(comment.id)
      return before ? [mergeReviewComment(comment, before)] : []
    }),
    ...saved.filter((comment) => comment?.review && !listed.has(comment.id)),
  ]
}
