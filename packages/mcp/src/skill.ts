/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { cp, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The design skill this package ships (Agent Skills format). */
export const SKILL_NAME = 'canvas4agents-design'

/** The skill's folder in this package (`skills/canvas4agents-design`, next to `dist/`). */
export const SKILL_DIR = fileURLToPath(new URL(`../skills/${SKILL_NAME}/`, import.meta.url))

export type SkillAgent = 'claude' | 'codex'

/**
 * The skills folder of an agent: for the user (default) or for the project in `cwd`. Claude Code
 * reads `~/.claude/skills` and `.claude/skills`; Codex `~/.agents/skills` and `.agents/skills`.
 */
export function skillsFolder(
  agent: SkillAgent,
  options: { project?: boolean; home?: string; cwd?: string } = {},
): string {
  const base = options.project ? (options.cwd ?? process.cwd()) : (options.home ?? homedir())
  return path.join(base, agent === 'claude' ? '.claude' : '.agents', 'skills')
}

export type InstallSkillResult =
  | { ok: true; path: string }
  | { ok: false; path: string; reason: 'exists' }

/**
 * Copies the skill's folder into a skills folder (`<folder>/canvas4agents-design`). An existing
 * copy stays unless `force`.
 */
export async function installSkill(
  folder: string,
  options: { force?: boolean; source?: string } = {},
): Promise<InstallSkillResult> {
  const target = path.join(path.resolve(folder), SKILL_NAME)
  const exists = await stat(target).then(
    () => true,
    () => false,
  )
  if (exists && !options.force) return { ok: false, path: target, reason: 'exists' }
  await cp(options.source ?? SKILL_DIR, target, { recursive: true, force: true })
  return { ok: true, path: target }
}

const withoutFrontmatter = (text: string) => text.replace(/^---\n[\s\S]*?\n---\n+/, '')

/**
 * The skill as one text, for clients without skills (the MCP prompt `canvas4agents-design`): its
 * instructions, then the Craft adapter it points to.
 */
export function skillText(source: string = SKILL_DIR): string {
  const skill = withoutFrontmatter(readFileSync(path.join(source, 'SKILL.md'), 'utf8'))
  const adapter = readFileSync(path.join(source, 'references', 'craft-adapter.md'), 'utf8')
  return `${skill.trim()}\n\n---\n\nreferences/craft-adapter.md:\n\n${adapter.trim()}\n`
}

/** The skill's `description` from its frontmatter. */
export function skillDescription(source: string = SKILL_DIR): string {
  const text = readFileSync(path.join(source, 'SKILL.md'), 'utf8')
  return /^description:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? ''
}

export type InstallSkillCommand = {
  /** A skills folder of your own. */
  dir?: string
  claude?: boolean
  codex?: boolean
  /** The project's skills folders (in `cwd`) instead of the user's. */
  project?: boolean
  force?: boolean
  home?: string
  cwd?: string
}

/**
 * `canvas4agents-mcp install-skill`: copies the skill to each folder asked for, or, with none,
 * prints where it would go and how to copy it. Returns the exit code.
 */
export async function installSkillCommand(
  options: InstallSkillCommand,
  print: (line: string) => void,
): Promise<number> {
  const where = { project: Boolean(options.project), ...pick(options) }
  const folders = [
    ...(options.dir ? [path.resolve(options.cwd ?? process.cwd(), options.dir)] : []),
    ...(options.claude ? [skillsFolder('claude', where)] : []),
    ...(options.codex ? [skillsFolder('codex', where)] : []),
  ]
  if (!folders.length) {
    print(`The ${SKILL_NAME} skill is in ${SKILL_DIR}`)
    print("Copy it into your agent's skills folder, for example:")
    for (const [agent, label] of [
      ['claude', 'Claude Code'],
      ['codex', 'Codex'],
    ] as const) {
      const folder = skillsFolder(agent, where)
      print(`  ${label}: ${path.join(folder, SKILL_NAME)}`)
      print(`    canvas4agents-mcp install-skill --${agent}${options.project ? ' --project' : ''}`)
      print(`    (or: mkdir -p "${folder}" && cp -R "${SKILL_DIR}" "${folder}/")`)
    }
    print('  Another agent: canvas4agents-mcp install-skill --dir <its skills folder>')
    return 0
  }
  let code = 0
  for (const folder of folders) {
    const result = await installSkill(folder, { force: Boolean(options.force) })
    if (result.ok) print(`Installed ${result.path}`)
    else {
      print(`${result.path} exists: left as is (pass --force to replace it).`)
      code = 1
    }
  }
  return code
}

const pick = (options: InstallSkillCommand) => ({
  ...(options.home ? { home: options.home } : {}),
  ...(options.cwd ? { cwd: options.cwd } : {}),
})
