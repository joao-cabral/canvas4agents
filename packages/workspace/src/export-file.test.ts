import { mkdir, mkdtemp, readdir, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { writeProjectFile } from './export-file.js'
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
    ).rejects.toThrow('through a link')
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
  })
})
