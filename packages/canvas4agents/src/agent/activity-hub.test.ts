import { describe, expect, it } from 'vitest'
import { ActivityHub as Activity, BUSY_STALE_MS, REPLAY_MS } from './activity-hub.js'

// An editor shows a glow and a Stop button while an agent's turn runs, and replays what it missed
// after a reconnect: the hub must say "busy" only for turns that used the project, stop only those,
// and never keep a lost turn busy forever.

const event = (project: string, label = 'Reading Home') =>
  ({ project, action: 'read', label, phase: 'start', artboard: 'home' }) as const

describe('agent activity', () => {
  it('counts a turn as running between its events, for sessions that used the canvas', () => {
    const activity = new Activity()
    const statuses: boolean[] = []
    activity.subscribe('a', (message) => {
      if (message.type === 'status') statuses.push(message.status.busy)
    })
    // Before any turn event arrives, a tool call alone does not say a turn runs.
    activity.touch('a', 's1', 0)
    expect(activity.status('a', 0).busy).toBe(false)

    activity.execution('other', true, 1)
    activity.execution('s1', true, 2)
    expect(activity.status('a', 2).busy).toBe(true)
    expect(activity.status('b', 2).busy).toBe(false)
    activity.execution('s1', false, 3)
    expect(activity.status('a', 3).busy).toBe(false)

    // Once turn events flow, a session's first tool call marks its turn as running.
    activity.touch('a', 's2', 4)
    expect(activity.status('a', 4).busy).toBe(true)
    expect(activity.status('a', 4 + BUSY_STALE_MS).busy).toBe(false)
    expect(statuses).toEqual([true, false, true])
  })

  it('stops only the running turns of the canvas, when it can', async () => {
    const activity = new Activity()
    activity.execution('x', true, 0)
    activity.touch('a', 's1')
    activity.touch('a', 's2')
    activity.touch('b', 's3')
    activity.execution('s2', false)
    expect(activity.status('a').canStop).toBe(false)
    expect(await activity.stop('a')).toBe(0)

    const stopped: string[] = []
    const remove = activity.setStopper('a', async (session) => {
      stopped.push(session)
      return true
    })
    expect(activity.status('a').canStop).toBe(true)
    expect(await activity.stop('a')).toBe(1)
    expect(stopped).toEqual(['s1'])
    remove()
    expect(activity.status('a').canStop).toBe(false)
  })

  it('replays the recent events a reconnecting page missed', () => {
    const activity = new Activity()
    const first = activity.publish(event('a'), 1000)
    activity.publish(event('b'), 1000)
    const third = activity.publish(event('a', 'Looking at Home'), 2000)
    expect(activity.since('a', first.id, 2000).map((entry) => entry.label)).toEqual([
      'Looking at Home',
    ])
    expect(activity.since('a', 0, 1000 + REPLAY_MS + 1)).toEqual([third])
  })
})
