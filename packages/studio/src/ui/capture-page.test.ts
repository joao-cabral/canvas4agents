import { captureArtboardPage } from 'canvas4agents/react'
import { describe, expect, test } from 'vitest'
import type { StudioApi, StudioProject } from '../api.js'
import { capturePage } from './capture-page.js'

// canvas_capture in a chat draws the artboard in a frame of its own: it must find the page
// whatever the canvas shows (another file, an artboard asleep as a still), and say which step
// failed when it cannot.

const editor = {
  viewport: 'desktop' as const,
  artboards: [{ id: 'home', name: 'Home', html: '<h1>saved</h1>', width: 1280 }],
  htmlOf: (id: string) => (id === 'home' ? '<h1>edited</h1>' : ''),
}

const landing: StudioProject = {
  key: 'p',
  name: 'Site',
  directory: '/site',
  file: { key: 'p/landing', slug: 'landing', name: 'Landing' },
  files: [],
  artboards: [{ id: 'cafe', name: 'Cafe', width: 1440, version: 'v1', createdAt: 0 }],
}

function api(project: StudioProject | undefined, html = '<h1>Café</h1>') {
  const calls: string[] = []
  const value: Pick<StudioApi, 'state' | 'readArtboard'> = {
    state: async (key, file) => {
      calls.push(`state ${key} ${file}`)
      return { hubPort: null, hubError: null, projects: project ? [project] : [] }
    },
    readArtboard: async (file, id) => {
      calls.push(`read ${file} ${id}`)
      return id === 'cafe' ? { html, version: 'v1' } : undefined
    },
  }
  return { value, calls }
}

describe('capturePage', () => {
  test('the file shown: the canvas HTML (edits not saved yet), at its width on screen', async () => {
    const { value, calls } = api(landing)
    const page = await capturePage(value, 'p', editor, 'papelaria', {
      file: 'papelaria',
      id: 'home',
    })
    expect(page).toEqual({ html: '<h1>edited</h1>', width: 1280 })
    expect(calls).toEqual([])
    const mobile = await capturePage(value, 'p', { ...editor, viewport: 'mobile' }, 'papelaria', {
      file: 'papelaria',
      id: 'home',
    })
    expect(mobile.width).toBeLessThan(500)
  })

  test('another file: read from the backend, at the artboard width; the canvas stays', async () => {
    const { value, calls } = api(landing)
    const page = await capturePage(value, 'p', editor, 'papelaria', { file: 'landing', id: 'cafe' })
    expect(page).toEqual({ html: '<h1>Café</h1>', width: 1440 })
    expect(calls).toEqual(['state p landing', 'read p/landing cafe'])
  })

  test('says what is missing: the file, the artboard', async () => {
    const other = { ...landing, file: { ...landing.file, slug: 'home-page' } }
    await expect(
      capturePage(api(other).value, 'p', editor, 'papelaria', { file: 'landing', id: 'cafe' }),
    ).rejects.toThrow('no canvas file "landing"')
    await expect(
      capturePage(api(landing).value, 'p', editor, 'papelaria', { file: 'landing', id: 'gone' }),
    ).rejects.toThrow('has no artboard "gone"')
  })
})

describe('captureArtboardPage', () => {
  test('a page whose frame never reports ready fails at the loading step', async () => {
    // jsdom runs no script in the frame: the bridge never says it is ready.
    await expect(
      captureArtboardPage({ html: '<h1>x</h1>', width: 800, timeoutMs: 50 }),
    ).rejects.toThrow(/^Capture failed while loading the artboard's page: .*did not report ready/)
    expect(document.querySelector('iframe')).toBeNull()
  })
})
