// @vitest-environment node
/// <reference types="node" />
import { chmod, mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { projectFolder } from './project-folder.js'

// Desktop chat apps start MCP servers in `/`: --studio with no folder must still get a project.

const cleanups: string[] = []
afterEach(async () => {
  for (const dir of cleanups.splice(0)) {
    await chmod(dir, 0o755).catch(() => {})
    await rm(dir, { recursive: true, force: true })
  }
})
const temp = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'c4a-folder-'))
  cleanups.push(dir)
  return dir
}

describe('projectFolder', () => {
  it('uses a given folder as is, relative to the current one', async () => {
    const cwd = await temp()
    expect(projectFolder('site', { cwd })).toEqual({
      directory: path.join(cwd, 'site'),
      fallback: false,
    })
  })

  it('expands ~ in a given folder (JSON configs pass it without a shell)', async () => {
    const home = await temp()
    expect(projectFolder('~/work/site', { cwd: '/', home }).directory).toBe(
      path.join(home, 'work/site'),
    )
    expect(projectFolder('~', { cwd: '/', home }).directory).toBe(home)
  })

  it('uses the current folder when it can hold a project', async () => {
    const cwd = await temp()
    expect(projectFolder(undefined, { cwd })).toEqual({ directory: cwd, fallback: false })
  })

  it('falls back to ~/canvas4agents in the root folder, creating it', async () => {
    const home = await temp()
    const result = projectFolder(undefined, { cwd: '/', home })
    expect(result).toEqual({ directory: path.join(home, 'canvas4agents'), fallback: true })
    expect((await stat(result.directory)).isDirectory()).toBe(true)
  })

  it('falls back in the home folder and in an app’s hidden folder (ChatGPT starts it in ~/.codex)', async () => {
    const home = await temp()
    const fallback = { directory: path.join(home, 'canvas4agents'), fallback: true }
    for (const where of ['.codex', '.codex/sessions', '']) {
      const cwd = path.join(home, where)
      await mkdir(cwd, { recursive: true })
      expect([where, projectFolder(undefined, { cwd, home })]).toEqual([where, fallback])
    }
    // A plain folder of home, or outside it, is a project.
    const work = path.join(home, 'work', '.site')
    await mkdir(work, { recursive: true })
    expect(projectFolder(undefined, { cwd: work, home }).fallback).toBe(false)
    const outside = await temp()
    expect(projectFolder(undefined, { cwd: outside, home }).fallback).toBe(false)
  })

  it.skipIf(process.getuid?.() === 0)(
    'falls back when the current folder is not writable',
    async () => {
      const home = await temp()
      const cwd = path.join(await temp(), 'locked')
      await mkdir(cwd)
      cleanups.unshift(cwd)
      await chmod(cwd, 0o555)
      expect(projectFolder(undefined, { cwd, home }).fallback).toBe(true)
    },
  )
})
