import { describe, expect, it } from 'vitest'
import { liveUrlFor } from './studio-app.js'

describe('liveUrlFor', () => {
  it('defaults to the hub of the state', () => {
    expect(liveUrlFor(undefined, 4810)).toBe('ws://127.0.0.1:4810')
    expect(liveUrlFor(undefined, null)).toBeUndefined()
  })

  it('keeps a fixed URL whatever the state says', () => {
    expect(liveUrlFor('ws://127.0.0.1:9000/t/live', 4810)).toBe('ws://127.0.0.1:9000/t/live')
    expect(liveUrlFor('ws://127.0.0.1:9000/t/live', null)).toBe('ws://127.0.0.1:9000/t/live')
  })

  it('derives the URL from the hub port with a function', () => {
    const url = (port: number | undefined) =>
      port ? `ws://127.0.0.1:${port}/panel-token/live` : undefined
    expect(liveUrlFor(url, 4810)).toBe('ws://127.0.0.1:4810/panel-token/live')
    expect(liveUrlFor(url, null)).toBeUndefined()
    expect(liveUrlFor(url, undefined)).toBeUndefined()
  })
})
