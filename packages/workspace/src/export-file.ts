import type { FileHandle } from 'node:fs/promises'
import { lstat, mkdir, open, readdir, realpath, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  DEFAULT_EXPORT_FOLDER,
  EXPORT_EXTENSIONS,
  exportFileName,
  numberedName,
} from 'canvas4agents/export'
import { atomicWrite } from './canvas-file.js'

export type WriteProjectFileOptions = {
  /** Replace a file of that name. Default: keep it and add `-2`, `-3`… before the extension. */
  overwrite?: boolean
}

/**
 * A path outside the project folder, or one that leads out of it through a link: a host answers
 * it as forbidden (the Studio server's `403`), not as a failure.
 */
export class OutsideProjectError extends Error {
  override name = 'OutsideProjectError'
}

/** How many numbered names to try before giving up. */
const MAX_NUMBERED = 1000

/**
 * Creates a new file in `folder` named `name`, or `name` numbered (`-2`, `-3`… before the
 * extension, {@link numberedName}) when that is taken: each try opens with `wx`, so two writers
 * never get the same file. Returns the open file (empty) and the name it got; close it.
 */
export async function uniqueExportPath(
  folder: string,
  name: string,
): Promise<{ name: string; path: string; handle: FileHandle }> {
  for (let count = 1; count <= MAX_NUMBERED; count++) {
    const candidate = numberedName(name, count)
    const target = path.join(folder, candidate)
    try {
      return { name: candidate, path: target, handle: await open(target, 'wx') }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error(`Too many files named like "${name}" in the folder.`)
}

/**
 * Writes an exported file at `relative` (`/` between folders) inside `directory`, making its
 * folders. Refuses a path that leaves the folder, by `..`, by being absolute, or through a link
 * that points outside ({@link OutsideProjectError}). Never replaces a file unless `overwrite`: the name gets `-2`, `-3`…
 * ({@link uniqueExportPath}). Returns the path written, relative to `directory`.
 */
export async function writeProjectFile(
  directory: string,
  relative: string,
  data: Uint8Array,
  options: WriteProjectFileOptions = {},
): Promise<string> {
  await mkdir(path.resolve(directory), { recursive: true })
  const root = await realpath(path.resolve(directory))
  const parts = relative.split('/').filter((part) => part && part !== '.')
  if (!parts.length || parts.some((part) => part === '..' || part.includes('\\'))) {
    throw new Error(`The path "${relative}" is not a file inside the project.`)
  }
  const target = path.resolve(root, ...parts)
  const inside = (where: string) => where === root || where.startsWith(root + path.sep)
  if (!inside(target)) {
    throw new OutsideProjectError(`The path "${relative}" is not inside the project.`)
  }
  const folder = path.dirname(target)
  await mkdir(folder, { recursive: true })
  // A folder on the way may be a link to elsewhere: the real place must be inside too.
  if (!inside(await realpath(folder))) {
    throw new OutsideProjectError(`The path "${relative}" leads out of the project through a link.`)
  }
  const shown = (file: string) => path.relative(root, file).split(path.sep).join('/')
  if (options.overwrite) {
    await atomicWrite(target, data)
    return shown(target)
  }
  const created = await uniqueExportPath(folder, path.basename(target))
  try {
    await created.handle.writeFile(data)
    await created.handle.close()
  } catch (error) {
    await created.handle.close().catch(() => {})
    await rm(created.path, { force: true })
    throw error
  }
  return shown(created.path)
}

/** `path` with a leading `~` made the home folder (`home`, default this user's). */
export function expandHome(where: string, home = homedir()): string {
  if (where === '~') return home
  if (/^~[/\\]/.test(where)) return path.join(home, where.slice(2))
  return where
}

export type WriteFileAtOptions = {
  /** Replace a file there. Default: keep it, and number the new one or refuse ({@link numbered}). */
  overwrite?: boolean
  /** A name taken gets `-2`, `-3`… before the extension; else the write is refused. */
  numbered?: boolean
  /** The home folder `~` stands for. Default this user's. */
  home?: string
}

/**
 * Writes an exported file anywhere on this machine, where a person asked for it (canvas_export's
 * absolute or `~` `path`, a save dialog): `target` is the file, absolute or starting with `~`;
 * its name must end in an export extension and not start with a dot, and its folder must exist
 * (it is not made). An existing file is replaced only with `overwrite`; with `numbered` the new
 * one gets `-2`, `-3`…, else the write is refused. Returns the absolute path written.
 */
export async function writeFileAt(
  target: string,
  data: Uint8Array,
  options: WriteFileAtOptions = {},
): Promise<string> {
  const expanded = expandHome(target.trim(), options.home)
  if (!path.isAbsolute(expanded)) {
    throw new Error(`The path "${target}" is not absolute: start it with / or ~.`)
  }
  const file = path.resolve(expanded)
  const name = path.basename(file)
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (
    name.startsWith('.') ||
    !name.includes('.') ||
    !(EXPORT_EXTENSIONS as readonly string[]).includes(extension)
  ) {
    throw new Error(
      `"${name}" is not a name an export may have: end it in .${EXPORT_EXTENSIONS.join(', .')}.`,
    )
  }
  const folder = path.dirname(file)
  const info = await stat(folder).catch(() => undefined)
  if (!info?.isDirectory()) throw new Error(`The folder "${folder}" does not exist.`)
  if (options.overwrite) {
    await atomicWrite(file, data)
    return file
  }
  if (options.numbered) {
    const created = await uniqueExportPath(folder, name)
    try {
      await created.handle.writeFile(data)
      await created.handle.close()
    } catch (error) {
      await created.handle.close().catch(() => {})
      await rm(created.path, { force: true })
      throw error
    }
    return created.path
  }
  let handle: FileHandle
  try {
    handle = await open(file, 'wx')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(
        `"${file}" already exists: pass overwrite: true to replace it, or another name.`,
      )
    }
    throw error
  }
  try {
    await handle.writeFile(data)
    await handle.close()
  } catch (error) {
    await handle.close().catch(() => {})
    await rm(file, { force: true })
    throw error
  }
  return file
}

/** A file in a project's export folder ({@link listExports}). */
export type ExportEntry = {
  name: string
  /** Relative to the project folder, `/` between folders. */
  path: string
  /** Its extension: `png`, `svg`, `pdf`, `html` or `zip`. */
  format: string
  /** Last change, in ms since 1970. */
  time: number
  size: number
}

/**
 * Saves an exported file the person made (a Studio's Export menu) in the project's export folder
 * (`.canvas4agents/exports/`, where canvas_export writes), never over a file. `name` must be a
 * plain file name ({@link exportFileName}). Returns the entry written.
 */
export async function saveExport(
  directory: string,
  name: string,
  data: Uint8Array,
): Promise<ExportEntry> {
  const plain = exportFileName(name)
  if (!plain) throw new Error(`"${name}" is not a file name an export may have.`)
  const written = await writeProjectFile(directory, `${DEFAULT_EXPORT_FOLDER}/${plain}`, data)
  const info = await stat(path.join(directory, ...written.split('/')))
  return entryOf(written, info.mtimeMs, info.size)
}

const entryOf = (relative: string, time: number, size: number): ExportEntry => {
  const name = relative.slice(relative.lastIndexOf('/') + 1)
  return {
    name,
    path: relative,
    format: name.slice(name.lastIndexOf('.') + 1).toLowerCase(),
    time: Math.round(time),
    size,
  }
}

/**
 * The files in a project's export folder, newest first (at most `limit`, default 50): exports of
 * the Studio and of canvas_export. Hidden and half-written files and links are left out (a link
 * may point anywhere, and {@link exportFileOf} refuses it). Empty when the folder does not exist
 * or leads out of the project ({@link exportFolderLeavesProject} tells the two apart).
 */
export async function listExports(directory: string, limit = 50): Promise<ExportEntry[]> {
  const root = await realpath(path.resolve(directory)).catch(() => undefined)
  if (!root) return []
  const folder = path.join(root, ...DEFAULT_EXPORT_FOLDER.split('/'))
  const real = await realpath(folder).catch(() => undefined)
  if (!real?.startsWith(root + path.sep)) return []
  const names = await readdir(real).catch(() => [] as string[])
  const entries: ExportEntry[] = []
  for (const name of names) {
    if (name.startsWith('.')) continue
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
    if (!(EXPORT_EXTENSIONS as readonly string[]).includes(extension)) continue
    const info = await lstat(path.join(real, name)).catch(() => undefined)
    if (!info?.isFile()) continue
    entries.push(entryOf(`${DEFAULT_EXPORT_FOLDER}/${name}`, info.mtimeMs, info.size))
  }
  return entries.sort((a, b) => b.time - a.time || a.name.localeCompare(b.name)).slice(0, limit)
}

/**
 * Whether the project's export folder, or a folder on its way, is a link to a place outside the
 * project (or to nothing): exports are then neither saved, listed nor opened there. A folder not
 * made yet does not leave.
 */
export async function exportFolderLeavesProject(directory: string): Promise<boolean> {
  const root = await realpath(path.resolve(directory)).catch(() => undefined)
  if (!root) return false
  const inside = (where: string) => where === root || where.startsWith(root + path.sep)
  let where = path.join(root, ...DEFAULT_EXPORT_FOLDER.split('/'))
  while (where !== root && inside(where)) {
    const real = await realpath(where).catch(() => undefined)
    if (real) return !inside(real)
    if ((await lstat(where).catch(() => undefined))?.isSymbolicLink()) return true
    where = path.dirname(where)
  }
  return false
}

/**
 * The file on disk of an export folder's `relative` path (as {@link listExports} gives it), or
 * undefined when it is not a file directly in the project's export folder (links followed).
 */
export async function exportFileOf(
  directory: string,
  relative: unknown,
): Promise<string | undefined> {
  if (typeof relative !== 'string' || !relative.startsWith(`${DEFAULT_EXPORT_FOLDER}/`)) {
    return undefined
  }
  const name = exportFileName(relative.slice(DEFAULT_EXPORT_FOLDER.length + 1))
  if (!name) return undefined
  const root = await realpath(path.resolve(directory)).catch(() => undefined)
  if (!root) return undefined
  const folder = await realpath(path.join(root, ...DEFAULT_EXPORT_FOLDER.split('/'))).catch(
    () => undefined,
  )
  const file = folder ? await realpath(path.join(folder, name)).catch(() => undefined) : undefined
  if (!folder?.startsWith(root + path.sep) || file !== path.join(folder, name)) return undefined
  return (await stat(file).catch(() => undefined))?.isFile() ? file : undefined
}
