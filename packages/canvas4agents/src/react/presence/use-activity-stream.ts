// The activity of an agent (events, status, drafts) as React state, for AgentPresenceLayer: from a
// server-sent events URL, or from messages the host gets another way.
import { useCallback, useEffect, useReducer } from 'react'
import {
  type ActivityMessage,
  type ActivityState,
  EMPTY_ACTIVITY,
  parseActivityMessage,
  reduceActivity,
} from '../../agent/activity.js'

/** The event names of an activity stream; the data of each is JSON. */
export const ACTIVITY_EVENT_TYPES = ['agent', 'status', 'draft'] as const

type Action = ActivityMessage | { type: 'reset' }

function reducer(state: ActivityState, action: Action): ActivityState {
  return action.type === 'reset' ? EMPTY_ACTIVITY : reduceActivity(state, action)
}

/**
 * Activity state reduced from messages the host delivers (a WebSocket, a window message, a test):
 * `[state, dispatch]`. Messages from JSON go through `parseActivityMessage` first.
 */
export function useActivityState(
  initial: ActivityState = EMPTY_ACTIVITY,
): [ActivityState, (message: ActivityMessage) => void] {
  const [state, dispatch] = useReducer(reducer, initial)
  const send = useCallback((message: ActivityMessage) => dispatch(message), [])
  return [state, send]
}

/**
 * Activity state from a server-sent events URL (events `agent`, `status`, `draft`, JSON data as
 * `parseActivityMessage` reads it). The connection closes on unmount or when `url` changes (the
 * state starts over) and reconnects on its own as `EventSource` does; events seen again after a
 * reconnect are skipped. Without `url`, `enabled: false` or `EventSource`, the state stays empty.
 */
export function useActivityStream(
  url: string | undefined,
  options: { enabled?: boolean } = {},
): ActivityState {
  const { enabled = true } = options
  const [state, dispatch] = useReducer(reducer, EMPTY_ACTIVITY)
  useEffect(() => {
    dispatch({ type: 'reset' })
    if (!url || !enabled || typeof EventSource !== 'function') return
    const source = new EventSource(url)
    const listeners = ACTIVITY_EVENT_TYPES.map((type) => {
      const listener = (event: Event) => {
        let data: unknown
        try {
          data = JSON.parse(String((event as MessageEvent).data))
        } catch {
          return
        }
        const message = parseActivityMessage(type, data)
        if (message) dispatch(message)
      }
      source.addEventListener(type, listener)
      return [type, listener] as const
    })
    return () => {
      for (const [type, listener] of listeners) source.removeEventListener(type, listener)
      source.close()
    }
  }, [url, enabled])
  return state
}
