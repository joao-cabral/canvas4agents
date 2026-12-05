import { expect, test } from 'vitest'
import { ArtboardChannel, type ArtboardChannelEvent } from './channel.js'
import { COMMAND_KEY, EVENT_KEY } from './protocol.js'

/**
 * The artboard's HTML can run scripts that post bridge-shaped messages, and so can any other
 * window. Only the own iframe, from an opaque origin, answering a pending command may resolve it;
 * accepting anything else would let a page (or another artboard) write HTML into this one.
 */
test('the channel only trusts its own opaque iframe and settles pending commands on reload', async () => {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const source = frame.contentWindow
  if (!source) throw new Error('jsdom iframe without a window')
  const sent: { id: string }[] = []
  source.postMessage = ((message: { [COMMAND_KEY]: string; id: string }) => {
    sent.push(message)
  }) as typeof source.postMessage
  const events: ArtboardChannelEvent[] = []
  const channel = new ArtboardChannel(frame, { onEvent: (event) => events.push(event) })
  const deliver = (data: unknown, from: Window | null, origin = 'null') =>
    window.dispatchEvent(new MessageEvent('message', { data, source: from, origin }))

  const pending = channel.send({ type: 'serialize' })
  const id = sent[0]?.id ?? ''
  const answer = { [EVENT_KEY]: 'result', id, ok: true, html: '<p>ok</p>' }
  deliver({ ...answer, html: '<p>forged</p>' }, window)
  deliver({ ...answer, html: '<p>same origin</p>' }, source, window.location.origin)
  deliver(answer, source)
  expect(await pending).toEqual({ ok: true, html: '<p>ok</p>' })

  const lost = channel.send({ type: 'tree' })
  deliver({ [EVENT_KEY]: 'ready', height: 10 }, source)
  expect(await lost).toEqual({ ok: false, error: 'reloaded' })
  expect(events).toEqual([{ type: 'ready', height: 10 }])

  channel.dispose()
  expect(await channel.send({ type: 'tree' })).toEqual({ ok: false, error: 'detached' })
})
