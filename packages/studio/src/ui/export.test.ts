import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportedStatus, exportTime, saveExported } from './export.js'

// A host's download hook was "anything but false means saved"; it may now also say where. The
// browser download stays the way out whenever nobody else keeps the file.

describe('saveExported', () => {
  const blob = new Blob(['x'])
  const clicked: string[] = []
  afterEach(() => {
    vi.restoreAllMocks()
    clicked.length = 0
  })
  const browser = () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push(this.download)
    })
  }

  it('keeps the old answers of a host: false downloads, nothing is saved', async () => {
    browser()
    const save = vi.fn()
    expect(await saveExported('a.png', blob, { download: () => false, save })).toBeUndefined()
    expect(clicked).toEqual(['a.png'])
    // A host that answers false is not overridden by the server.
    expect(save).not.toHaveBeenCalled()
    const saved = await saveExported('a.png', blob, { download: async () => undefined })
    expect(saved).toMatchObject({ name: 'a.png', format: 'png' })
    expect(saved?.path).toBeUndefined()
    expect(exportedStatus('a.png', saved)).toBe('Exported a.png')
    expect(clicked).toEqual(['a.png'])
  })

  it('takes where the host put it, and its label', async () => {
    const saved = await saveExported('a.png', blob, {
      download: () => ({ name: 'a-2.png', path: 'out/a-2.png', label: 7 }),
    })
    expect(saved).toMatchObject({ name: 'a-2.png', path: 'out/a-2.png', format: 'png' })
    expect(saved?.label).toBeUndefined()
    expect(exportedStatus('a.png', saved)).toBe('Exported a-2.png in out')
    expect(exportedStatus('a.png', { name: 'a.png', format: 'png', time: 0, label: 'Saved' })).toBe(
      'Saved',
    )
  })

  it('saves through the server without a host download, and downloads when that fails', async () => {
    browser()
    const entry = { name: 'a.png', path: '.canvas4agents/exports/a.png', format: 'png', time: 1 }
    expect(await saveExported('a.png', blob, { save: async () => entry })).toBe(entry)
    expect(
      await saveExported('a.png', blob, {
        save: async () => {
          throw new Error('404')
        },
      }),
    ).toBeUndefined()
    expect(clicked).toEqual(['a.png'])
  })
})

describe('exportTime', () => {
  it('says how long ago', () => {
    const now = Date.UTC(2026, 11, 19, 12)
    expect(exportTime(now - 20_000, now)).toBe('just now')
    expect(exportTime(now - 5 * 60_000, now)).toBe('5 min ago')
    expect(exportTime(now - 3 * 3_600_000, now)).toBe('3 h ago')
    expect(exportTime(now - 3 * 86_400_000, now)).toMatch(/16/)
  })
})
