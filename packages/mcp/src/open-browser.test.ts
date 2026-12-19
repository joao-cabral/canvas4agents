import { describe, expect, it } from 'vitest'
import { browserCommand, editorOpener } from './open-browser.js'

describe('browserCommand', () => {
  it('uses the opener of each platform', () => {
    expect(browserCommand('http://x/', 'darwin')).toEqual({ command: 'open', args: ['http://x/'] })
    expect(browserCommand('http://x/', 'linux')).toEqual({
      command: 'xdg-open',
      args: ['http://x/'],
    })
    expect(browserCommand('http://x/', 'win32').args.at(-1)).toBe('http://x/')
  })
})

describe('editorOpener', () => {
  it('opens once while no editor connects, then again after the quiet time', async () => {
    let time = 0
    let connected = false
    const opened: string[] = []
    const open = editorOpener({
      connected: () => connected,
      open: async (url) => {
        opened.push(url)
        return true
      },
      quietMs: 1000,
      now: () => time,
    })
    expect(await open('a')).toBe(true)
    expect(await open('b')).toBe(false)
    time = 1500
    connected = true
    expect(await open('c')).toBe(false)
    connected = false
    expect(await open('d')).toBe(true)
    expect(opened).toEqual(['a', 'd'])
  })
})
