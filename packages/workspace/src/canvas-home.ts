/// <reference types="node" />
import { realpathSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

/**
 * This person's canvas4agents folder, outside every project: `~/.canvas4agents`, or
 * `CANVAS4AGENTS_HOME`.
 */
export function canvasHome(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return env.CANVAS4AGENTS_HOME
    ? path.resolve(env.CANVAS4AGENTS_HOME)
    : path.join(home, '.canvas4agents')
}

/** Makes a folder and those on its way; inside {@link canvasHome}, open to this person only. */
export async function ensureFolder(folder: string): Promise<void> {
  const home = canvasHome()
  const own = folder === home || folder.startsWith(home + path.sep)
  await mkdir(folder, { recursive: true, ...(own ? { mode: 0o700 } : {}) })
}

/** The real path of `where`, links followed, also when its last parts do not exist yet. */
export function canonical(where: string): string {
  const absolute = path.resolve(where)
  try {
    return realpathSync.native(absolute)
  } catch {
    const parent = path.dirname(absolute)
    return parent === absolute ? absolute : path.join(canonical(parent), path.basename(absolute))
  }
}
