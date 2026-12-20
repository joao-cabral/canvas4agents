import { mkdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import { atomicWrite } from './canvas-file.js'

/**
 * Writes an exported file at `relative` (`/` between folders) inside `directory`, making its
 * folders. Refuses a path that leaves the folder, by `..`, by being absolute, or through a link
 * that points outside. Returns the path relative to `directory`.
 */
export async function writeProjectFile(
  directory: string,
  relative: string,
  data: Uint8Array,
): Promise<string> {
  const root = await realpath(path.resolve(directory))
  const parts = relative.split('/').filter((part) => part && part !== '.')
  if (!parts.length || parts.some((part) => part === '..' || part.includes('\\'))) {
    throw new Error(`The path "${relative}" is not a file inside the project.`)
  }
  const target = path.resolve(root, ...parts)
  const inside = (where: string) => where === root || where.startsWith(root + path.sep)
  if (!inside(target)) throw new Error(`The path "${relative}" is not inside the project.`)
  const folder = path.dirname(target)
  await mkdir(folder, { recursive: true })
  // A folder on the way may be a link to elsewhere: the real place must be inside too.
  if (!inside(await realpath(folder))) {
    throw new Error(`The path "${relative}" leads out of the project through a link.`)
  }
  await atomicWrite(target, data)
  return path.relative(root, target).split(path.sep).join('/')
}
