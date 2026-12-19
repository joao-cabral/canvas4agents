/// <reference types="node" />
import type { IncomingMessage, ServerResponse } from 'node:http'
import { type ActivityHub, type DraftTracker, sse } from 'canvas4agents/agent'

/** Keep-alive comments on the activity stream at most this far apart. */
export const ACTIVITY_PING_MS = 15_000

/**
 * Streams a project's activity as server-sent events (event names `agent`, `status`, `draft`; the
 * format `useActivityStream` in canvas4agents/react reads): the status and current drafts at once,
 * the events of the last few seconds a reconnecting page missed (`Last-Event-ID`), then every new
 * message until the page goes. Call it from a `GET` route of your server.
 */
export function serveActivity(
  hub: ActivityHub,
  project: string,
  request: IncomingMessage,
  response: ServerResponse,
  options: { drafts?: DraftTracker; pingMs?: number } = {},
): void {
  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.write('retry: 2000\n\n')
  response.write(sse({ type: 'status', status: hub.status(project) }))
  for (const draft of options.drafts?.of(project) ?? [])
    response.write(sse({ type: 'draft', draft }))
  const header = request.headers['last-event-id']
  const last = Number(header)
  if (header && Number.isSafeInteger(last)) {
    for (const event of hub.since(project, last)) response.write(sse({ type: 'agent', event }))
  }
  const off = hub.subscribe(project, (message) => response.write(sse(message)))
  const ping = setInterval(() => response.write(': ping\n\n'), options.pingMs ?? ACTIVITY_PING_MS)
  ping.unref()
  response.on('close', () => {
    off()
    clearInterval(ping)
  })
}
