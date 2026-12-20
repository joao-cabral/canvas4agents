// Names of exported files and the folder they go to.

export type ExportFormat = 'png' | 'svg' | 'pdf' | 'html'

export const EXPORT_FORMATS: readonly ExportFormat[] = ['png', 'svg', 'pdf', 'html']

export const EXPORT_MIME: Record<ExportFormat | 'zip', string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  html: 'text/html',
  zip: 'application/zip',
}

/** Where the agent's exports go, relative to the project folder. */
export const DEFAULT_EXPORT_FOLDER = '.canvas4agents/exports'

/** A file name from an artboard's name: lowercase words joined by `-`, at most 80 characters. */
export function exportBaseName(name: string, fallback = 'artboard'): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
  return slug || fallback
}

/** `names` made unique by adding `-2`, `-3`… to repeats (compared without case). */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const extension = dot > 0 ? name.slice(dot) : ''
    let candidate = name
    for (let count = 2; used.has(candidate.toLowerCase()); count++) {
      candidate = `${stem}-${count}${extension}`
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}

/**
 * A folder inside the project, from what the agent passed: relative, with `/` between folders,
 * no `..`, no drive or home. Throws with the reason otherwise. `''` and `.` are the project folder.
 */
export function exportFolder(path: string | undefined): string {
  if (path === undefined || path === null) return DEFAULT_EXPORT_FOLDER
  if (typeof path !== 'string') throw new Error('`path` must be a folder inside the project.')
  const trimmed = path.trim()
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses.
  if (/[\u0000-\u001f]/.test(trimmed) || trimmed.includes('\\')) {
    throw new Error(
      `The path "${path}" has characters a folder name cannot have here; use "/" between folders.`,
    )
  }
  if (/^(\/|~|[a-z]:)/i.test(trimmed)) {
    throw new Error(
      `The path "${path}" is not inside the project: pass a folder relative to the project, such as "${DEFAULT_EXPORT_FOLDER}".`,
    )
  }
  const parts = trimmed.split('/').filter((part) => part && part !== '.')
  if (parts.some((part) => part === '..')) {
    throw new Error(
      `The path "${path}" goes out of the project with "..": pass a folder inside it.`,
    )
  }
  return parts.join('/')
}
