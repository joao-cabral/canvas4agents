import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { numberedName } from 'canvas4agents/export'
import { afterEach, describe, expect, it } from 'vitest'
import {
  exportFileOf,
  exportFolderLeavesProject,
  listExports,
  OutsideProjectError,
  saveExport,
  uniqueExportPath,
  writeProjectFile,
} from './export-file.js'
import { Project } from './project.js'
import { toolProject } from './tool-project.js'

// canvas_export writes where the agent asks, so the folder of the project is a hard edge: no
// `..`, no absolute path, no link to elsewhere.
const folders: string[] = []
const temporary = async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'c4a-export-'))
  folders.push(folder)
  return folder
}
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

describe('writeProjectFile', () => {
  it('writes inside the project, making the folders, and returns the relative path', async () => {
    const project = await temporary()
    const where = await writeProjectFile(
      project,
      '.canvas4agents/exports/home.png',
      new Uint8Array([1, 2]),
    )
    expect(where).toBe('.canvas4agents/exports/home.png')
    expect([...(await readFile(path.join(project, where)))]).toEqual([1, 2])
    // Written whole through a temporary file, which is gone.
    expect(await readdir(path.join(project, '.canvas4agents/exports'))).toEqual(['home.png'])
  })

  it('refuses paths that leave the project', async () => {
    const project = await temporary()
    const data = new Uint8Array([1])
    await expect(writeProjectFile(project, '../out.png', data)).rejects.toThrow('not a file inside')
    await expect(writeProjectFile(project, 'a/../../out.png', data)).rejects.toThrow(
      'not a file inside',
    )
    await expect(writeProjectFile(project, '', data)).rejects.toThrow('not a file inside')
  })

  it('refuses a folder that links out of the project', async () => {
    const project = await temporary()
    const outside = await temporary()
    await mkdir(path.join(project, 'exports'))
    await symlink(outside, path.join(project, 'exports', 'away'))
    await expect(
      writeProjectFile(project, 'exports/away/file.png', new Uint8Array([1])),
    ).rejects.toThrow(OutsideProjectError)
    expect(await readdir(outside)).toEqual([])
  })

  it('is the tool project’s writeFile, unless turned off', async () => {
    const directory = await temporary()
    const tools = toolProject(new Project(directory))
    expect(await tools.writeFile?.('exports/a.html', new TextEncoder().encode('<p>a</p>'))).toBe(
      'exports/a.html',
    )
    expect(await readFile(path.join(directory, 'exports/a.html'), 'utf8')).toBe('<p>a</p>')
    expect(toolProject(new Project(directory), { writeFile: false }).writeFile).toBeUndefined()
    // Again: kept, numbered; or replaced when asked.
    expect(await tools.writeFile?.('exports/a.html', new TextEncoder().encode('<p>b</p>'))).toBe(
      'exports/a-2.html',
    )
    expect(
      await tools.writeFile?.('exports/a.html', new TextEncoder().encode('<p>c</p>'), {
        overwrite: true,
      }),
    ).toBe('exports/a.html')
    expect(await readFile(path.join(directory, 'exports/a.html'), 'utf8')).toBe('<p>c</p>')
  })
})

// The Studio, a host's panel and canvas_export share one rule for a name taken: the file there
// stays, the new one gets -2, -3… before the extension.
describe('never overwrite', () => {
  it('numbers a repeat before the extension, unless overwrite', async () => {
    const project = await temporary()
    const write = (data: number, overwrite?: boolean) =>
      writeProjectFile(project, 'out/home@2x.png', new Uint8Array([data]), { overwrite })
    expect(await write(1)).toBe('out/home@2x.png')
    expect(await write(2)).toBe('out/home@2x-2.png')
    expect(await write(3)).toBe('out/home@2x-3.png')
    expect(await write(4, true)).toBe('out/home@2x.png')
    const read = async (name: string) => [...(await readFile(path.join(project, 'out', name)))]
    expect(await read('home@2x.png')).toEqual([4])
    expect(await read('home@2x-2.png')).toEqual([2])
    expect((await readdir(path.join(project, 'out'))).sort()).toEqual([
      'home@2x-2.png',
      'home@2x-3.png',
      'home@2x.png',
    ])
  })

  it('gives writers at the same time each their own file (wx, then the next number)', async () => {
    const project = await temporary()
    const written = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        writeProjectFile(project, 'out/page.pdf', new Uint8Array([index])),
      ),
    )
    expect(new Set(written).size).toBe(12)
    expect([...written].sort()).toEqual(
      [
        'out/page.pdf',
        ...Array.from({ length: 11 }, (_, index) => `out/page-${index + 2}.pdf`),
      ].sort(),
    )
    // Each file holds what its writer wrote.
    const bytes = await Promise.all(
      written.map(async (where) => (await readFile(path.join(project, where)))[0]),
    )
    expect(bytes.sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([...Array(12).keys()])
  })

  it('reserves a name with uniqueExportPath', async () => {
    const folder = await temporary()
    const first = await uniqueExportPath(folder, 'a.svg')
    const second = await uniqueExportPath(folder, 'a.svg')
    await first.handle.close()
    await second.handle.close()
    expect([first.name, second.name]).toEqual(['a.svg', 'a-2.svg'])
    expect(numberedName('noext', 3)).toBe('noext-3')
  })
})

describe('the export folder', () => {
  it('saves a person’s export there, lists the exports newest first, finds their files', async () => {
    const project = await temporary()
    const first = await saveExport(project, 'home.png', new Uint8Array([1]))
    expect(first).toMatchObject({
      name: 'home.png',
      path: '.canvas4agents/exports/home.png',
      format: 'png',
      size: 1,
    })
    const folder = path.join(project, '.canvas4agents/exports')
    await utimes(path.join(folder, 'home.png'), new Date(1000), new Date(1000))
    const second = await saveExport(project, 'home.png', new Uint8Array([1, 2]))
    expect(second.path).toBe('.canvas4agents/exports/home-2.png')
    await writeFile(path.join(folder, '.home.png.abc.tmp'), '')
    await writeFile(path.join(folder, 'notes.txt'), '')
    expect((await listExports(project)).map((entry) => entry.name)).toEqual([
      'home-2.png',
      'home.png',
    ])
    expect(await listExports(project, 1)).toHaveLength(1)
    await expect(saveExport(project, '../x.png', new Uint8Array())).rejects.toThrow('file name')
    await expect(saveExport(project, 'x.exe', new Uint8Array())).rejects.toThrow('file name')

    expect(await exportFileOf(project, second.path)).toBe(
      path.join(await realpath(folder), 'home-2.png'),
    )
    for (const outside of [
      '.canvas4agents/exports/../x.png',
      '.canvas4agents/exports/missing.png',
      '.canvas4agents/exports/notes.txt',
      'elsewhere/home.png',
      '/etc/hosts',
      7,
    ]) {
      expect(await exportFileOf(project, outside)).toBeUndefined()
    }
  })

  it('lists nothing and finds nothing through a folder that links out', async () => {
    const project = await temporary()
    const outside = await temporary()
    await writeFile(path.join(outside, 'secret.png'), 'x')
    await mkdir(path.join(project, '.canvas4agents'))
    await symlink(outside, path.join(project, '.canvas4agents/exports'))
    expect(await listExports(project)).toEqual([])
    expect(await exportFileOf(project, '.canvas4agents/exports/secret.png')).toBeUndefined()
    expect(await listExports(path.join(project, 'missing'))).toEqual([])
    expect(await exportFolderLeavesProject(project)).toBe(true)
    await expect(saveExport(project, 'a.png', new Uint8Array([1]))).rejects.toThrow(
      OutsideProjectError,
    )
    expect(await readdir(outside)).toEqual(['secret.png'])
  })

  it('tells a folder that leaves the project from one not made yet', async () => {
    const project = await temporary()
    const outside = await temporary()
    expect(await exportFolderLeavesProject(project)).toBe(false)
    await mkdir(path.join(project, '.canvas4agents/exports'), { recursive: true })
    expect(await exportFolderLeavesProject(project)).toBe(false)
    await rm(path.join(project, '.canvas4agents'), { recursive: true })
    // The canvas folder itself linked out, the export folder not made yet.
    await symlink(outside, path.join(project, '.canvas4agents'))
    expect(await exportFolderLeavesProject(project)).toBe(true)
    await rm(path.join(project, '.canvas4agents'))
    // A link to nothing.
    await mkdir(path.join(project, '.canvas4agents'))
    await symlink(path.join(outside, 'gone'), path.join(project, '.canvas4agents/exports'))
    expect(await exportFolderLeavesProject(project)).toBe(true)
  })

  it('leaves links out of the list, wherever they point', async () => {
    const project = await temporary()
    const outside = await temporary()
    await writeFile(path.join(outside, 'secret.png'), 'secret')
    await saveExport(project, 'home.png', new Uint8Array([1]))
    const folder = path.join(project, '.canvas4agents/exports')
    await symlink(path.join(outside, 'secret.png'), path.join(folder, 'secret.png'))
    await symlink(path.join(folder, 'home.png'), path.join(folder, 'again.png'))
    expect((await listExports(project)).map((entry) => entry.name)).toEqual(['home.png'])
    expect(await exportFileOf(project, '.canvas4agents/exports/secret.png')).toBeUndefined()
    expect(await exportFileOf(project, '.canvas4agents/exports/again.png')).toBeUndefined()
  })
})
