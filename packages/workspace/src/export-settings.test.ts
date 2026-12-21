// @vitest-environment node
/// <reference types="node" />
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { expandHome, writeFileAt } from './export-file.js'
import {
  exportDialogFolder,
  listSavedExports,
  rememberSavedExport,
  SETTINGS_FILE,
  savedExportFileOf,
} from './export-settings.js'

// Exports saved outside the project: written only where asked, never over a file unless told,
// and remembered by the project (the dialog's next folder, the files to list and reveal).

let dir: string
let root: string
let out: string
const data = new TextEncoder().encode('bytes')

beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), 'c4a-saved-')))
  root = path.join(dir, 'site', '.canvas4agents')
  out = path.join(dir, 'Desktop')
  await mkdir(out)
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('writeFileAt', () => {
  it('writes a new file, and refuses one there unless overwrite or numbered', async () => {
    const target = path.join(out, 'home.png')
    expect(await writeFileAt(target, data)).toBe(target)
    await expect(writeFileAt(target, data)).rejects.toThrow('already exists: pass overwrite')
    expect(await writeFileAt(target, data, { numbered: true })).toBe(path.join(out, 'home-2.png'))
    await writeFileAt(target, new TextEncoder().encode('new'), { overwrite: true })
    expect(await readFile(target, 'utf8')).toBe('new')
  })

  it('takes ~ for the home folder, and only absolute paths', async () => {
    expect(expandHome('~', '/home/ana')).toBe('/home/ana')
    expect(expandHome('~/Desktop/a.png', '/home/ana')).toBe(path.join('/home/ana', 'Desktop/a.png'))
    expect(expandHome('~ana/a.png', '/home/ana')).toBe('~ana/a.png')
    expect(await writeFileAt('~/Desktop/a.png', data, { home: dir })).toBe(path.join(out, 'a.png'))
    await expect(writeFileAt('Desktop/a.png', data)).rejects.toThrow('is not absolute')
  })

  it('needs a folder that exists and a name an export may have', async () => {
    await expect(writeFileAt(path.join(dir, 'nope', 'a.png'), data)).rejects.toThrow(
      'does not exist',
    )
    await writeFile(path.join(dir, 'file'), 'x')
    await expect(writeFileAt(path.join(dir, 'file', 'a.png'), data)).rejects.toThrow(
      'does not exist',
    )
    for (const name of ['.hidden.png', 'script.sh', 'noext']) {
      await expect(writeFileAt(path.join(out, name), data)).rejects.toThrow('not a name an export')
    }
  })
})

describe('saved exports', () => {
  it('remembers the folder chosen last for the dialog, else the fallbacks', async () => {
    const downloads = path.join(dir, 'Downloads')
    expect(await exportDialogFolder(root, [path.join(dir, 'missing'), dir])).toBe(dir)
    await mkdir(downloads)
    expect(await exportDialogFolder(root, [downloads, dir])).toBe(downloads)
    await rememberSavedExport(root, path.join(out, 'a.png'), 1)
    expect(await exportDialogFolder(root, [downloads])).toBe(out)
    // A folder removed since: the fallbacks again.
    await rm(out, { recursive: true })
    expect(await exportDialogFolder(root, [downloads])).toBe(downloads)
  })

  it('lists the files still there, newest first, and keeps other settings', async () => {
    await mkdir(root, { recursive: true })
    await writeFile(path.join(root, SETTINGS_FILE), JSON.stringify({ other: 1 }))
    const a = path.join(out, 'a.png')
    const b = path.join(out, 'b.pdf')
    await writeFile(a, 'a')
    await writeFile(b, 'b')
    await rememberSavedExport(root, a, 1)
    await rememberSavedExport(root, b, 2)
    await rememberSavedExport(root, path.join(out, 'gone.png'), 3)
    const listed = await listSavedExports(root)
    expect(listed.map((entry) => entry.name).sort()).toEqual(['a.png', 'b.pdf'])
    expect(listed[0]?.path).toMatch(/^\//)
    const settings = JSON.parse(await readFile(path.join(root, SETTINGS_FILE), 'utf8'))
    expect(settings.other).toBe(1)
    expect(await savedExportFileOf(root, a)).toBe(a)
    // Only files it remembers, and still files.
    expect(await savedExportFileOf(root, path.join(out, 'gone.png'))).toBeUndefined()
    expect(await savedExportFileOf(root, path.join(dir, 'other.png'))).toBeUndefined()
    expect(await savedExportFileOf(root, 'a.png')).toBeUndefined()
  })

  it('reads a broken settings file as empty', async () => {
    await mkdir(root, { recursive: true })
    await writeFile(path.join(root, SETTINGS_FILE), '{oops')
    expect(await listSavedExports(root)).toEqual([])
    await writeFile(
      path.join(root, SETTINGS_FILE),
      JSON.stringify({ saveAs: { folder: 'relative', files: [{ path: 'x.png', time: 1 }, 7] } }),
    )
    expect(await exportDialogFolder(root, [])).toBeUndefined()
    expect(await listSavedExports(root)).toEqual([])
  })
})
