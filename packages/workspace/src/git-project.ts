/// <reference types="node" />
// Which project a folder belongs to, the same for every Git worktree of a clone. Git's own files
// are read, so it works without git installed; anything odd in them means "not a repository".
import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { canonical } from './canvas-home.js'

export type GitProject = {
  /**
   * The path that names the project: the folder itself or, in a linked worktree, the same folder
   * of the main one. A bare repository has no main worktree: its Git folder stands for it.
   */
  readonly id: string
  /** The folder in the main worktree (itself when that is where it is); none when bare. */
  readonly main?: string
}

type Repository = GitProject & { readonly top: string }

/** The project of `directory`, links followed. Never fails. */
export function gitProject(directory: string): GitProject {
  const folder = canonical(directory)
  const repository = repositoryOf(folder)
  if (!repository) return { id: folder, main: folder }
  const inside = path.relative(repository.top, folder)
  return {
    id: path.join(repository.id, inside),
    ...(repository.main ? { main: path.join(repository.main, inside) } : {}),
  }
}

function repositoryOf(folder: string): Repository | undefined {
  for (let top = folder; ; top = path.dirname(top)) {
    const gitDir = gitDirOf(top)
    if (gitDir) return describe(top, gitDir)
    if (path.dirname(top) === top) return undefined
  }
}

/** The Git folder of a worktree: `.git`, or where a `.git` file points. */
function gitDirOf(top: string): string | undefined {
  const dot = path.join(top, '.git')
  const pointed = isFile(dot) ? /^gitdir: (.+)$/m.exec(read(dot) ?? '')?.[1]?.trim() : undefined
  const gitDir = pointed ? path.resolve(top, pointed) : dot
  return existsSync(path.join(gitDir, 'HEAD')) ? canonical(gitDir) : undefined
}

function describe(top: string, gitDir: string): Repository {
  const shared = read(path.join(gitDir, 'commondir'))?.trim()
  const common = shared ? canonical(path.resolve(gitDir, shared)) : gitDir
  const { bare, worktree } = coreConfig(common)
  if (bare) return { top, id: common }
  const main = shared ? mainOf(common, worktree) : top
  if (!main) return { top, id: common }
  // A submodule is a folder of the repository around it, so it follows that one's worktrees.
  if (isFile(path.join(main, '.git')) && common.includes(`${path.sep}modules${path.sep}`)) {
    const around = repositoryOf(path.dirname(main))
    if (around) {
      const inside = path.relative(around.top, main)
      return {
        top,
        id: path.join(around.id, inside),
        ...(around.main ? { main: path.join(around.main, inside) } : {}),
      }
    }
  }
  return { top, id: main, main }
}

function mainOf(common: string, worktree: string | undefined): string | undefined {
  const main = worktree
    ? path.resolve(common, worktree)
    : path.basename(common) === '.git'
      ? path.dirname(common)
      : undefined
  return main && existsSync(main) ? canonical(main) : undefined
}

/** `core.bare` and `core.worktree` of a repository. */
function coreConfig(common: string): { bare: boolean; worktree?: string } {
  let section = ''
  let bare = false
  let worktree: string | undefined
  const text = ['config', 'config.worktree'].map((name) => read(path.join(common, name)) ?? '')
  for (const line of text.join('\n').split('\n')) {
    const heading = /^\s*\[([^\]]+)\]/.exec(line)
    if (heading) section = heading[1]?.trim().toLowerCase() ?? ''
    const entry = section === 'core' ? /^\s*(\w+)\s*(?:=\s*(.*?)\s*)?$/.exec(line) : null
    const value = entry?.[2]?.replace(/^"(.*)"$/, '$1')
    if (entry?.[1]?.toLowerCase() === 'bare') bare = !/^(false|no|off|0)$/i.test(value ?? 'true')
    if (entry?.[1]?.toLowerCase() === 'worktree') worktree = value
  }
  return { bare, ...(worktree ? { worktree } : {}) }
}

const isFile = (file: string) => statSync(file, { throwIfNoEntry: false })?.isFile() === true

function read(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}
