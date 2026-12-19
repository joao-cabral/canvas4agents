// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { installSkill, installSkillCommand, SKILL_DIR, skillsFolder, skillText } from './skill.js'

// The skill must reach an agent's skills folder whole (with its references), never clobber a copy
// the user changed, and read the same when a client only takes prompts.

const cleanups: string[] = []
afterEach(async () => {
  for (const dir of cleanups.splice(0)) await rm(dir, { recursive: true, force: true })
})
const temp = async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'c4a-skill-'))
  cleanups.push(dir)
  return dir
}

describe('design skill', () => {
  it('ships host-neutral, with a relative link to its adapter', async () => {
    const skill = await readFile(path.join(SKILL_DIR, 'SKILL.md'), 'utf8')
    expect(skill).toMatch(/^---\nname: canvas4agents-design\ndescription: /)
    expect(skill).toContain('](references/craft-adapter.md)')
    expect(skill).not.toContain('{{SKILL_DIR}}')
    expect(skill).not.toContain('Studio panel')
    expect(skill).toContain('MIT')
    expect(skill).toContain('Apache-2.0')
    expect(skillText()).toContain('| Skill verb')
  })

  it('copies the folder, and keeps an existing copy unless forced', async () => {
    const folder = await temp()
    const first = await installSkill(folder)
    expect(first).toEqual({ ok: true, path: path.join(folder, 'canvas4agents-design') })
    expect((await readdir(first.path)).sort()).toEqual(['SKILL.md', 'references'])
    expect(await readdir(path.join(first.path, 'references'))).toEqual(['craft-adapter.md'])

    await writeFile(path.join(first.path, 'SKILL.md'), 'mine')
    expect(await installSkill(folder)).toEqual({ ok: false, path: first.path, reason: 'exists' })
    expect(await readFile(path.join(first.path, 'SKILL.md'), 'utf8')).toBe('mine')
    expect(await installSkill(folder, { force: true })).toMatchObject({ ok: true })
    expect(await readFile(path.join(first.path, 'SKILL.md'), 'utf8')).toContain('name:')
  })

  it('installs for Claude Code and Codex, for the user or the project', async () => {
    const home = await temp()
    const cwd = await temp()
    expect(skillsFolder('claude', { home })).toBe(path.join(home, '.claude', 'skills'))
    expect(skillsFolder('codex', { project: true, cwd })).toBe(path.join(cwd, '.agents', 'skills'))

    const lines: string[] = []
    expect(
      await installSkillCommand({ claude: true, codex: true, home }, (l) => lines.push(l)),
    ).toBe(0)
    expect(lines).toEqual([
      `Installed ${path.join(home, '.claude', 'skills', 'canvas4agents-design')}`,
      `Installed ${path.join(home, '.agents', 'skills', 'canvas4agents-design')}`,
    ])
    expect(await installSkillCommand({ claude: true, home }, () => {})).toBe(1)
    expect(await installSkillCommand({ dir: 'skills', cwd }, () => {})).toBe(0)
    expect(await readdir(path.join(cwd, 'skills'))).toEqual(['canvas4agents-design'])
  })

  it('only prints where it would go without a target', async () => {
    const home = await temp()
    const lines: string[] = []
    expect(await installSkillCommand({ home }, (line) => lines.push(line))).toBe(0)
    expect(lines.join('\n')).toContain(path.join(home, '.claude', 'skills', 'canvas4agents-design'))
    expect(lines.join('\n')).toContain('install-skill --codex')
    expect(await readdir(home)).toEqual([])
  })
})
