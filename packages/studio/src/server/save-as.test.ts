// @vitest-environment node
/// <reference types="node" />
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { SETTINGS_FILE, Workspace } from '@canvas4agents/workspace'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStudioBackend, type StudioBackendOptions } from './backend.js'
import { type StudioServer, startStudioServer } from './index.js'
import type { SaveDialogRequest } from './save-dialog.js'

// "Save as…" is the one way the Studio writes outside the project: only where the person picked
// in the save dialog the server itself opened in that same request, never a path the page names.
// It remembers the folder for the next dialog, lists the file with Open and Reveal, and without a
// dialog it saves in the project and says why.

let dir: string
let out: string
let workspace: Workspace
let project: string
let root: string
const data = new TextEncoder().encode('png bytes')

beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(tmpdir(), 'c4a-save-as-')))
  out = path.join(dir, 'Desktop')
  await mkdir(out)
  workspace = new Workspace()
  const site = workspace.open(path.join(dir, 'site'))
  await (await site.createFile('Main')).create([{ name: 'Home', html: '<h1>Home</h1>' }])
  project = site.key
  root = site.root
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** A dialog that answers in order, and records what it was asked. */
function dialog(...answers: ({ path: string } | { canceled: true } | { unavailable: string })[]) {
  const asked: SaveDialogRequest[] = []
  const show: NonNullable<StudioBackendOptions['saveDialog']> = async (request) => {
    asked.push(request)
    const answer = answers.shift() ?? { canceled: true as const }
    return 'path' in answer ? { ...answer, tool: 'osascript' as const } : answer
  }
  return { show, asked }
}

describe('saveExportAs', () => {
  it('writes where the person chose, remembers the folder, lists and opens it', async () => {
    const first = path.join(out, 'hero.png')
    const { show, asked } = dialog({ path: first }, { path: path.join(out, 'again') })
    const opened: string[] = []
    const backend = createStudioBackend({
      workspace,
      saveDialog: show,
      openExports: (file, how) => void opened.push(`${how} ${file}`),
    })
    const saved = await backend.saveExportAs({ project, name: 'home@2x.png', data })
    expect(saved).toMatchObject({
      status: 'saved',
      open: true,
      export: { name: 'hero.png', path: first, format: 'png', size: data.byteLength },
    })
    expect(await readFile(first, 'utf8')).toBe('png bytes')
    // The first dialog opens in Downloads (else home); the next one where the person saved.
    const downloads = path.join(homedir(), 'Downloads')
    expect([downloads, homedir()]).toContain(asked[0]?.folder)
    expect(asked[0]?.name).toBe('home@2x.png')
    const again = await backend.saveExportAs({ project, name: 'home@2x.png', data })
    expect(asked[1]?.folder).toBe(out)
    // The extension the person dropped is added, and that name was not confirmed: numbered.
    expect(again.export?.path).toBe(path.join(out, 'again.png'))
    const settings = JSON.parse(await readFile(path.join(root, SETTINGS_FILE), 'utf8'))
    expect(settings.saveAs.folder).toBe(out)

    const listed = await backend.exports({ project })
    expect(listed.exports.map((entry) => entry.path)).toEqual(
      expect.arrayContaining([first, path.join(out, 'again.png')]),
    )
    await backend.revealExport({ project, path: first })
    expect(opened).toEqual([`reveal ${first}`])
  })

  it('replaces a file only when the dialog confirmed it, else numbers the new one', async () => {
    const taken = path.join(out, 'hero.png')
    await writeFile(taken, 'old')
    const confirmed = createStudioBackend({ workspace, saveDialog: dialog({ path: taken }).show })
    await confirmed.saveExportAs({ project, name: 'hero.png', data })
    expect(await readFile(taken, 'utf8')).toBe('png bytes')

    // kdialog may not ask: the file there stays.
    await writeFile(taken, 'old')
    const unconfirmed = createStudioBackend({
      workspace,
      saveDialog: async () => ({ path: taken, tool: 'kdialog' }),
    })
    const numbered = await unconfirmed.saveExportAs({ project, name: 'hero.png', data })
    expect(numbered.export?.path).toBe(path.join(out, 'hero-2.png'))
    expect(await readFile(taken, 'utf8')).toBe('old')
  })

  it('writes nothing when the person closes the dialog', async () => {
    const backend = createStudioBackend({ workspace, saveDialog: dialog({ canceled: true }).show })
    expect(await backend.saveExportAs({ project, name: 'home.png', data })).toEqual({
      status: 'canceled',
      open: false,
    })
    expect(await readdir(out)).toEqual([])
    expect((await backend.exports({ project })).exports).toEqual([])
  })

  it('without a dialog, saves in the project and says why', async () => {
    const off = createStudioBackend({ workspace })
    expect(await off.saveExportAs({ project, name: 'home.png', data })).toMatchObject({
      status: 'project',
      reason: 'this server shows no save dialog',
      export: { path: '.canvas4agents/exports/home.png' },
    })
    const none = createStudioBackend({
      workspace,
      saveDialog: dialog({ unavailable: 'no display' }).show,
    })
    expect(await none.saveExportAs({ project, name: 'home.png', data })).toMatchObject({
      status: 'project',
      reason: 'no save dialog here: no display',
      export: { path: '.canvas4agents/exports/home-2.png' },
    })
  })

  it('takes no path from the caller: only a plain name, and opens only files it wrote', async () => {
    const { show, asked } = dialog({ path: path.join(out, 'ok.png') })
    const backend = createStudioBackend({ workspace, saveDialog: show, openExports: () => {} })
    // A path in the name, or a `path` argument, is not a destination.
    for (const name of ['../../evil.png', '/tmp/evil.png', '~/evil.png', 'evil.sh']) {
      await expect(backend.saveExportAs({ project, name, data })).rejects.toThrow('bad file name')
    }
    const smuggled = await backend.run('saveExportAs', {
      project,
      name: 'home.png',
      data,
      path: path.join(dir, 'evil.png'),
    })
    expect((smuggled as { export?: { path?: string } }).export?.path).toBe(path.join(out, 'ok.png'))
    expect(asked).toHaveLength(1)
    // Open and Reveal reach the export folder and the files saved with the dialog, nothing else.
    const elsewhere = path.join(dir, 'secret.png')
    await writeFile(elsewhere, 'x')
    await expect(backend.openExport({ project, path: elsewhere })).rejects.toThrow(
      'not an export of the project',
    )
  })

  it('shows one dialog at a time', async () => {
    let release: (value: { path: string; tool: 'osascript' }) => void = () => {}
    const backend = createStudioBackend({
      workspace,
      saveDialog: () =>
        new Promise((resolve) => {
          release = resolve
        }),
    })
    const first = backend.saveExportAs({ project, name: 'a.png', data })
    await new Promise((resolve) => setTimeout(resolve, 10))
    await expect(backend.saveExportAs({ project, name: 'b.png', data })).rejects.toThrow(
      'a save dialog is already open',
    )
    release({ path: path.join(out, 'a.png'), tool: 'osascript' })
    expect((await first).status).toBe('saved')
  })
})

describe('POST /api/exports/<project>/save-as', () => {
  let studio: StudioServer
  afterEach(async () => {
    await studio?.close()
  })

  it('needs the Studio’s origin and a file type, and shows the dialog only then', async () => {
    const { show, asked } = dialog({ path: path.join(out, 'hero.png') })
    studio = await startStudioServer({ workspace, saveDialog: show, openExports: () => {} })
    const route = `/api/exports/${project}/save-as?name=home.png`
    const send = (headers: Record<string, string>) =>
      fetch(new URL(route, studio.url), { method: 'POST', body: 'png bytes', headers })
    const origin = new URL(studio.url).origin
    expect((await send({ 'content-type': 'image/png' })).status).toBe(403)
    expect((await send({ 'content-type': 'image/png', origin: 'http://evil.test' })).status).toBe(
      403,
    )
    expect((await send({ 'content-type': 'text/plain', origin })).status).toBe(415)
    expect((await send({ origin })).status).toBe(415)
    expect(asked).toEqual([])
    const ok = await send({ 'content-type': 'image/png', origin })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({
      status: 'saved',
      open: true,
      export: { name: 'hero.png', path: path.join(out, 'hero.png') },
    })
    expect(asked).toHaveLength(1)
  })
})
