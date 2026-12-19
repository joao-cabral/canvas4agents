// @vitest-environment node
/// <reference types="node" />
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ActivityHub } from 'canvas4agents/agent'
import { afterEach, describe, expect, it } from 'vitest'
import { serveActivity } from './activity-stream.js'

// A page that opens or reconnects must get the turn status at once and the events it missed,
// and only its project's events.

const closers: (() => void)[] = []
afterEach(() => {
  for (const close of closers.splice(0)) close()
})

describe('serveActivity', () => {
  it('sends the status, replays what a reconnecting page missed, then streams its project', async () => {
    const hub = new ActivityHub()
    const first = hub.publish({
      project: 'p',
      action: 'read',
      label: 'Reading Home',
      phase: 'start',
    })
    hub.publish({ project: 'p', action: 'read', label: 'Reading Home', phase: 'end', ok: true })
    const server = createServer((req, res) => serveActivity(hub, 'p', req, res))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    closers.push(() => server.close())
    const { port } = server.address() as AddressInfo

    const text = await new Promise<string>((resolve, reject) => {
      const req = request(
        { port, host: '127.0.0.1', path: '/', headers: { 'last-event-id': String(first.id) } },
        (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (chunk: string) => {
            body += chunk
            if (body.includes('Looking at the canvas')) {
              req.destroy()
              resolve(body)
            }
          })
        },
      )
      req.on('error', reject)
      req.end()
      setTimeout(() => {
        hub.publish({ project: 'other', action: 'look', label: 'Elsewhere', phase: 'start' })
        hub.publish({
          project: 'p',
          action: 'look',
          label: 'Looking at the canvas',
          phase: 'start',
        })
      }, 50)
    })
    expect(text).toContain('event: status\ndata: {"busy":false,"canStop":false}')
    expect(text.match(/event: agent/g)).toHaveLength(2)
    expect(text).toContain('"phase":"end"')
    expect(text).not.toContain('Elsewhere')
  })
})
