// The Studio's comments and the saved ones: the agent replies on disk (canvas_reply_comment) when
// no live editor shows the file, so the page reads them again when they change, and stops saying
// the agent is "working on it" once its turn is over even without a reply.
import type { ActivityState } from 'canvas4agents/agent'
import { awaitingAssistant, type CanvasComment, type CanvasCommentReply } from 'canvas4agents/react'
import { mergeReviewComment } from '../review-comments.js'

const time = (iso: string | undefined) => {
  const value = iso ? Date.parse(iso) : Number.NaN
  return Number.isFinite(value) ? value : 0
}

/**
 * The page's comments with what the saved ones add: replies it does not have (the agent's, or
 * another page's), and comments it never had (`known`: every id the page has shown). The page's
 * own changes win (a comment it deleted stays deleted, its edits and resolutions stay). `undefined`
 * when nothing changes.
 */
export function mergeComments(
  local: readonly CanvasComment[],
  saved: readonly CanvasComment[],
  known: ReadonlySet<string>,
): CanvasComment[] | undefined {
  const savedById = new Map(saved.map((comment) => [comment.id, comment]))
  let changed = false
  const merged = local.map((comment) => {
    const other = savedById.get(comment.id)
    // A comment of a review link follows the saved one, which follows the link.
    if (other && (comment.review || other.review)) {
      const next = mergeReviewComment(comment, other)
      if (JSON.stringify(next) !== JSON.stringify(comment)) changed = true
      return next
    }
    if (!other?.replies?.length) return comment
    const ids = new Set((comment.replies ?? []).map((reply) => reply.id))
    const missing = other.replies.filter((reply) => !ids.has(reply.id))
    if (!missing.length) return comment
    changed = true
    const replies: CanvasCommentReply[] = [...(comment.replies ?? []), ...missing].sort(
      (a, b) => time(a.createdAt) - time(b.createdAt),
    )
    return { ...comment, replies }
  })
  const gone = merged.filter((comment) => comment.review && !savedById.has(comment.id))
  if (gone.length) {
    changed = true
    for (const comment of gone) merged.splice(merged.indexOf(comment), 1)
  }
  const localIds = new Set(local.map((comment) => comment.id))
  for (const comment of saved) {
    if (localIds.has(comment.id) || known.has(comment.id)) continue
    merged.push(comment)
    changed = true
  }
  return changed ? merged : undefined
}

/** Quiet this long after the agent's last action on the canvas: its turn is over. */
export const SETTLE_QUIET_MS = 20_000
/** No action at all this long after the request: the agent is not on it. */
export const SETTLE_GIVE_UP_MS = 180_000

/**
 * Whether the agent is done with a comment sent to it that it did not answer: it is not busy, and
 * it acted on the canvas after the request and has been quiet for `SETTLE_QUIET_MS` (its turn
 * ended), or it did nothing for `SETTLE_GIVE_UP_MS`. A reply ends the wait by itself.
 */
export function assistantSettled(
  comment: CanvasComment,
  activity: Pick<ActivityState, 'status' | 'events'>,
  now: number,
): boolean {
  if (!awaitingAssistant(comment)) return false
  if (activity.status.busy) return false
  const sentAt = time(comment.replies?.at(-1)?.createdAt ?? comment.createdAt)
  const after = activity.events.filter((event) => event.at >= sentAt)
  const last = after.at(-1)
  if (!last) return now - sentAt >= SETTLE_GIVE_UP_MS
  const open = after.some(
    (event) =>
      event.phase === 'start' &&
      !after.some(
        (end) =>
          end.phase === 'end' &&
          end.action === event.action &&
          end.at >= event.at &&
          end.id > event.id,
      ),
  )
  // A call that never ended (its end lost): give up later.
  return now - last.at >= (open ? SETTLE_GIVE_UP_MS : SETTLE_QUIET_MS)
}
