import { accessSync, constants, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, parse, resolve } from 'node:path'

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
 * Without one it is the current folder, unless that is the file system's root or a folder this
 * process cannot write: desktop chat apps (Claude Desktop and others) start MCP servers in `/`.
 * Then it is `~/canvas4agents`, created if missing.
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
  if (current !== parse(current).root && writable(current)) {
    return { directory: current, fallback: false }
  }
  const directory = join(home, DEFAULT_PROJECT_NAME)
  mkdirSync(directory, { recursive: true })
  return { directory, fallback: true }
}
