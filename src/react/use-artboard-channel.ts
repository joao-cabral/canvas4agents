import { type RefObject, useEffect, useMemo, useRef } from 'react'
import {
  ArtboardChannel,
  type ArtboardChannelEvent,
  type ArtboardChannelOptions,
} from '../channel.js'
import type { ArtboardCommand, ArtboardResult } from '../protocol.js'

/** What a component needs from an artboard's channel: send a command, get its answer. */
export type ArtboardSender = {
  send: (command: ArtboardCommand) => Promise<ArtboardResult>
}

/**
 * {@link ArtboardChannel} bound to an iframe ref. The channel follows the ref, so the iframe can
 * remount (a `key` per reload) without a new channel; `onEvent` is read at call time, so passing a
 * new function every render is fine. The returned object is stable.
 *
 * ```tsx
 * const frame = useRef<HTMLIFrameElement>(null)
 * const channel = useArtboardChannel(frame, (event) => console.log(event))
 * <iframe ref={frame} sandbox="allow-scripts" srcDoc={srcDoc} />
 * ```
 */
export function useArtboardChannel(
  frame: RefObject<HTMLIFrameElement | null>,
  onEvent: (event: ArtboardChannelEvent) => void,
  options: Omit<ArtboardChannelOptions, 'onEvent' | 'window'> = {},
): ArtboardSender {
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent
  const channel = useRef<ArtboardChannel | null>(null)
  const { maxHtmlBytes, timeoutMs, thumbnailTimeoutMs } = options

  useEffect(() => {
    const created = new ArtboardChannel(() => frame.current, {
      onEvent: (event) => onEventRef.current(event),
      ...(maxHtmlBytes ? { maxHtmlBytes } : {}),
      ...(timeoutMs ? { timeoutMs } : {}),
      ...(thumbnailTimeoutMs ? { thumbnailTimeoutMs } : {}),
    })
    channel.current = created
    return () => {
      created.dispose()
      if (channel.current === created) channel.current = null
    }
  }, [frame, maxHtmlBytes, timeoutMs, thumbnailTimeoutMs])

  return useMemo(
    () => ({
      send: (command: ArtboardCommand) =>
        channel.current?.send(command) ?? Promise.resolve({ ok: false, error: 'not_ready' }),
    }),
    [],
  )
}
