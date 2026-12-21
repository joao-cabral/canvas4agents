import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StudioSaveAsResult } from '../api.js'
import {
  browserSavePicker,
  exportedStatus,
  exportTime,
  folderName,
  revealLabel,
  type SaveFilePicker,
  saveExported,
} from './export.js'

// Where an export goes decides whether the person finds it: "Save as…" lets them pick the place
// (the browser's dialog in its own tab, the host's or the server's in a host), and the project's
// folder stays the choice for whoever wants it there. Whatever fails, the file is never lost: a
// browser download is the last way out.

describe('saveExported', () => {
  const blob = new Blob(['x'], { type: 'image/png' })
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
  /** A browser save dialog: the person picks `name`, or closes it, or it cannot open here. */
  const picker = (answer: { name: string } | 'abort' | 'refused') => {
    const writes: string[] = []
    const calls: Parameters<SaveFilePicker>[0][] = []
    const pick: SaveFilePicker = async (options) => {
      calls.push(options)
      if (answer === 'abort') throw new DOMException('closed', 'AbortError')
      if (answer === 'refused') throw new DOMException('no gesture', 'SecurityError')
      return {
        name: answer.name,
        createWritable: async () => ({
          write: async (data: Blob) => void writes.push(await data.text()),
          close: async () => {},
        }),
      }
    }
    return { pick, writes, calls }
  }

  it('keeps the old answers of a host: false downloads, nothing is saved', async () => {
    browser()
    const save = vi.fn()
    expect(await saveExported('a.png', blob, { download: () => false, save })).toEqual({
      status: 'downloaded',
    })
    expect(clicked).toEqual(['a.png'])
    // A host that answers false is not overridden by the server.
    expect(save).not.toHaveBeenCalled()
    const saved = await saveExported('a.png', blob, { download: async () => undefined })
    expect(saved).toMatchObject({ status: 'saved', export: { name: 'a.png', format: 'png' } })
    expect(exportedStatus('a.png', saved)).toBe('Exported a.png')
  })

  it('takes where the host put it, and its label', async () => {
    const saved = await saveExported('a.png', blob, {
      download: () => ({ name: 'a-2.png', path: 'out/a-2.png', label: 7 }),
    })
    expect(saved).toMatchObject({ export: { name: 'a-2.png', path: 'out/a-2.png' } })
    expect(exportedStatus('a.png', saved)).toBe('Exported a-2.png in out')
    const labeled = {
      status: 'saved',
      export: { name: 'a.png', format: 'png', time: 0, label: 'Saved' },
    } as const
    expect(exportedStatus('a.png', labeled)).toBe('Saved')
  })

  it('in its own tab, opens the browser save dialog before drawing the file', async () => {
    const { pick, writes, calls } = picker({ name: 'hero.png' })
    const order: string[] = []
    const make = async () => {
      order.push('drawn')
      return blob
    }
    const counting: SaveFilePicker = async (options) => {
      order.push('dialog')
      return pick(options)
    }
    const saved = await saveExported('home@2x.png', make, { picker: counting })
    expect(order).toEqual(['dialog', 'drawn'])
    expect(writes).toEqual(['x'])
    expect(calls[0]).toMatchObject({
      suggestedName: 'home@2x.png',
      types: [{ accept: { 'image/png': ['.png'] } }],
      startIn: 'downloads',
    })
    expect(exportedStatus('home@2x.png', saved)).toBe('Saved hero.png')
  })

  it('writes nothing when the person closes the dialog', async () => {
    browser()
    const { pick, writes } = picker('abort')
    const make = vi.fn(async () => blob)
    const outcome = await saveExported('a.png', make, { picker: pick })
    expect(outcome).toEqual({ status: 'canceled' })
    expect(make).not.toHaveBeenCalled()
    expect(writes).toEqual([])
    expect(clicked).toEqual([])
    expect(exportedStatus('a.png', outcome)).toBe('Canceled: a.png was not saved')
  })

  it('downloads without a dialog in this browser, or when it cannot open', async () => {
    browser()
    expect(browserSavePicker({} as Window)).toBeUndefined()
    expect(await saveExported('a.png', blob, { picker: browserSavePicker() })).toEqual({
      status: 'downloaded',
    })
    const { pick } = picker('refused')
    expect(await saveExported('b.png', blob, { picker: pick })).toEqual({ status: 'downloaded' })
    expect(clicked).toEqual(['a.png', 'b.png'])
    expect(exportedStatus('b.png', { status: 'downloaded' })).toBe('Downloaded b.png')
  })

  it('in the project when asked, and when Save as… cannot reach a dialog', async () => {
    browser()
    const entry = { name: 'a.png', path: '.canvas4agents/exports/a.png', format: 'png', time: 1 }
    const { pick } = picker({ name: 'never.png' })
    const project = await saveExported('a.png', blob, {
      destination: 'project',
      picker: pick,
      save: async () => entry,
    })
    expect(project).toEqual({ status: 'saved', export: entry })
    expect(exportedStatus('a.png', project)).toBe('Exported a.png in .canvas4agents/exports')
    // A server that cannot keep it: the browser downloads it.
    const failed = await saveExported('a.png', blob, {
      destination: 'project',
      save: async () => {
        throw new Error('404')
      },
    })
    expect(failed).toEqual({ status: 'downloaded' })
    expect(clicked).toEqual(['a.png'])
  })

  it('inside a host, asks the server for its dialog and says where it went', async () => {
    browser()
    const answers: StudioSaveAsResult[] = [
      {
        status: 'saved',
        export: { name: 'home.png', path: '/Users/ana/Desktop/home.png', format: 'png', time: 1 },
        open: true,
      },
      { status: 'canceled' },
      {
        status: 'project',
        export: {
          name: 'home.png',
          path: '.canvas4agents/exports/home.png',
          format: 'png',
          time: 2,
        },
        reason: 'no save dialog here: no display',
      },
    ]
    const saveAs = vi.fn(async () => answers.shift() as StudioSaveAsResult)
    const save = vi.fn()
    const ways = { embedded: true, saveAs, save }
    const chosen = await saveExported('home.png', blob, ways)
    expect(chosen).toMatchObject({ status: 'saved', open: true })
    expect(exportedStatus('home.png', chosen)).toBe('Saved home.png in Desktop')
    expect(await saveExported('home.png', blob, ways)).toEqual({ status: 'canceled' })
    const fallback = await saveExported('home.png', blob, ways)
    expect(exportedStatus('home.png', fallback)).toBe(
      'Saved home.png in .canvas4agents/exports (no save dialog here: no display)',
    )
    expect(save).not.toHaveBeenCalled()
    expect(clicked).toEqual([])
  })

  it('inside a host, an older server without Save as… keeps it in the project', async () => {
    const entry = { name: 'a.png', path: '.canvas4agents/exports/a.png', format: 'png', time: 1 }
    const outcome = await saveExported('a.png', blob, {
      embedded: true,
      saveAs: async () => {
        throw new Error('unknown op')
      },
      save: async () => entry,
    })
    expect(outcome).toEqual({ status: 'saved', export: entry })
  })

  it('names folders and the file manager', () => {
    expect(folderName('/Users/ana/Desktop/home.png')).toBe('Desktop')
    expect(folderName('C:\\Users\\Ana\\Desktop\\home.png')).toBe('Desktop')
    expect(revealLabel('MacIntel')).toBe('Show in Finder')
    expect(revealLabel('Win32')).toBe('Show in Explorer')
    expect(revealLabel('Linux x86_64')).toBe('Show in folder')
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
