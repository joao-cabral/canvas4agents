import { accessSync, constants, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'

export type ProjectFolderOptions = { cwd?: string; home?: string }

/** The folder used when none is given and the current one cannot hold a project. */
export const DEFAULT_PROJECT_NAME = 'canvas4agents'

function writable(directory: string): boolean {
  try {
    accessSync(directory, constants.W_OK)
    return true
  } catch {
    return false
  }
}

/**
 * The project folder of --project / --studio. A folder given on the command line is used as is.
 * Without one it is the current folder, unless that is the file system's root, a folder this
 * process cannot write (desktop chat apps, such as Claude Desktop, start MCP servers in `/`), the
 * home folder itself, or a hidden folder in it (some apps start them in their own, such as
 * `~/.codex`). Then it is `~/canvas4agents`, created if missing.
 */
export function projectFolder(
  given: string | undefined,
  options: ProjectFolderOptions = {},
): { directory: string; fallback: boolean } {
  const cwd = options.cwd ?? process.cwd()
  const home = options.home ?? homedir()
  // JSON configs pass arguments without a shell, so `~` arrives as is.
  if (given) {
    const expanded = given === '~' || given.startsWith('~/') ? join(home, given.slice(1)) : given
    return { directory: resolve(cwd, expanded), fallback: false }
  }
  const current = resolve(cwd)
  const inHome = relative(resolve(home), current)
  const top = inHome.split(sep)[0] ?? ''
  const underHome = top !== '..' && !isAbsolute(inHome)
  // The home folder, or a hidden folder in it (`~/.codex`, `~/.codex/sessions`).
  const hidden = underHome && (inHome === '' || top.startsWith('.'))
  if (current !== parse(current).root && writable(current) && !hidden) {
    return { directory: current, fallback: false }
  }
  const directory = join(home, DEFAULT_PROJECT_NAME)
  mkdirSync(directory, { recursive: true })
  return { directory, fallback: true }
}
