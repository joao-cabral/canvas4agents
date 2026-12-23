/// <reference types="node" />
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
