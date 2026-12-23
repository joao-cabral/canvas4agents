// What a project remembers of the person's exports saved outside it (a save dialog): the folder
// chosen last, the dialog's next default, and the files saved there, which the Export menu lists
// with Open and Reveal. Kept in the canvas folder's `settings.json`, on this machine.
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { atomicWrite } from './canvas-file.js'
import type { ExportEntry } from './export-file.js'
import { withLock } from './lock.js'
import { SETTINGS_FILE } from './place.js'

export { SETTINGS_FILE }
/** How many files saved outside the project it remembers. */
export const SAVED_EXPORTS_LIMIT = 30

type SavedFile = { path: string; time: number }
type SaveAsSettings = { folder?: string; files?: SavedFile[] }

async function readSettings(root: string): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await readFile(path.join(root, SETTINGS_FILE), 'utf8')) as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

/** The `saveAs` settings, with only well-formed entries (absolute paths). */
async function saveAsOf(
  root: string,
): Promise<{ all: Record<string, unknown>; saveAs: SaveAsSettings }> {
  const all = await readSettings(root)
  const raw = (all.saveAs ?? {}) as { folder?: unknown; files?: unknown }
  const folder =
    typeof raw.folder === 'string' && path.isAbsolute(raw.folder) ? raw.folder : undefined
  const files = Array.isArray(raw.files)
    ? (raw.files as { path?: unknown; time?: unknown }[]).filter(
        (entry): entry is SavedFile =>
          Boolean(entry) &&
          typeof entry.path === 'string' &&
          path.isAbsolute(entry.path) &&
          typeof entry.time === 'number',
      )
    : []
  return { all, saveAs: { ...(folder ? { folder } : {}), files } }
}

const isFolder = async (where: string) =>
  (await stat(where).catch(() => undefined))?.isDirectory() === true

/**
 * The folder a save dialog opens in for a project (`root` is its canvas folder): the one chosen
 * last when it still exists, else `fallbacks` in order (such as `~/Downloads`, `~`) that exist.
 */
export async function exportDialogFolder(
  root: string,
  fallbacks: readonly string[],
): Promise<string | undefined> {
  const { folder } = (await saveAsOf(root)).saveAs
  for (const where of [folder, ...fallbacks]) {
    if (where && (await isFolder(where))) return where
  }
  return undefined
}

/**
 * Remembers a file the person saved outside the project (absolute): its folder becomes the
 * dialog's default, and the Export menu lists it. The newest {@link SAVED_EXPORTS_LIMIT} are kept.
 */
export async function rememberSavedExport(
  root: string,
  file: string,
  time = Date.now(),
): Promise<void> {
  await withLock(root, async () => {
    const { all, saveAs } = await saveAsOf(root)
    const files = [
      { path: file, time },
      ...(saveAs.files ?? []).filter((entry) => entry.path !== file),
    ].slice(0, SAVED_EXPORTS_LIMIT)
    const next = { ...all, saveAs: { folder: path.dirname(file), files } }
    await atomicWrite(path.join(root, SETTINGS_FILE), `${JSON.stringify(next, null, 2)}\n`)
  })
}

/** The remembered files saved outside the project that are still there, newest first. */
export async function listSavedExports(root: string): Promise<ExportEntry[]> {
  const entries: ExportEntry[] = []
  for (const entry of (await saveAsOf(root)).saveAs.files ?? []) {
    const info = await stat(entry.path).catch(() => undefined)
    if (!info?.isFile()) continue
    const name = path.basename(entry.path)
    entries.push({
      name,
      path: entry.path,
      format: name.slice(name.lastIndexOf('.') + 1).toLowerCase(),
      time: Math.round(info.mtimeMs),
      size: info.size,
    })
  }
  return entries.sort((a, b) => b.time - a.time)
}

/**
 * The file of `file` when it is one the project remembers as saved by the person outside it
 * ({@link rememberSavedExport}) and is still a file; undefined otherwise. What Open and Reveal
 * may reach besides the export folder.
 */
export async function savedExportFileOf(root: string, file: unknown): Promise<string | undefined> {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return undefined
  const known = (await saveAsOf(root)).saveAs.files?.some((entry) => entry.path === file)
  if (!known) return undefined
  return (await stat(file).catch(() => undefined))?.isFile() ? file : undefined
}
