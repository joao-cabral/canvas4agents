/** The review service: where the Studio's Share makes its links. */
export const REVIEW_SERVICE_URL = 'https://app.canvas4agents.dev'

/**
 * The service Share uses, or `undefined` when it is off. `CANVAS4AGENTS_REVIEW_URL` names another
 * one (a local one, for tests) or turns Share off with `off`. Over HTTP it is always off: whoever
 * reaches the server would share as the person who runs it.
 */
export function reviewServiceUrl(
  options: { http?: boolean; env?: Record<string, string | undefined> } = {},
): string | undefined {
  const setting = (options.env ?? process.env).CANVAS4AGENTS_REVIEW_URL?.trim()
  if (options.http || setting?.toLowerCase() === 'off') return undefined
  return setting || REVIEW_SERVICE_URL
}
