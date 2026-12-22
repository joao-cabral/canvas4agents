import { describe, expect, test } from 'vitest'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import { hasMotion, playArtboardMotion } from './play-motion.js'

const motion = {
  count: 1,
  duration: 300,
  infinite: false,
  time: 0,
  playing: false,
  end: 300,
  loop: 0,
  loopStart: 0,
}

/** An editor whose artboard sleeps until it is selected, then loads for one more try. */
function sleepingEditor(count = 1) {
  const log: string[] = []
  const handles = { current: new Map<string, unknown>() }
  let loading = 1
  const editor = {
    handles,
    selectArtboard: (id: string) => {
      log.push('wake')
      handles.current.set(id, {})
    },
    send: async (_id: string, command: { action: string }) => {
      if (loading-- > 0) return { ok: false, error: 'not_ready' }
      log.push(command.action)
      return { ok: true, motion: { ...motion, count } }
    },
  } as unknown as CanvasEditor
  return { editor, log }
}

describe('playing an artboard’s animations on the canvas', () => {
  test('is offered for keyframes and element.animate, not for a hover transition', () => {
    expect(hasMotion('<style>@keyframes in{to{opacity:1}}</style>')).toBe(true)
    expect(hasMotion('<script>el.animate([{opacity:0}],300)</script>')).toBe(true)
    expect(hasMotion('<style>a{transition:color .2s}</style>')).toBe(false)
  })

  test('wakes a sleeping artboard, shows its first frame and then plays', async () => {
    const { editor, log } = sleepingEditor()
    expect(await playArtboardMotion(() => editor, 'home')).toBe(true)
    expect(log).toEqual(['wake', 'seek', 'restart'])
  })

  test('stops when there is nothing to play, or when a newer click took over', async () => {
    const still = sleepingEditor(0)
    expect(await playArtboardMotion(() => still.editor, 'home')).toBe(false)
    expect(still.log).toEqual(['wake', 'seek'])
    const { editor, log } = sleepingEditor()
    expect(
      await playArtboardMotion(
        () => editor,
        'home',
        () => log.includes('seek'),
      ),
    ).toBe(false)
    expect(log).toEqual(['wake', 'seek'])
  })
})
