// Names of exported files and the folder they go to.

/**
 * `gif`, `webp`, `mp4` and `animated-svg` keep the animations; `component` is the code of an
 * artboard or element with only the CSS it uses.
 */
export type ExportFormat =
  | 'png'
  | 'svg'
  | 'pdf'
  | 'html'
  | 'gif'
  | 'webp'
  | 'mp4'
  | 'animated-svg'
  | 'component'

export const EXPORT_FORMATS: readonly ExportFormat[] = [
  'png',
  'svg',
  'pdf',
  'html',
  'gif',
  'webp',
  'mp4',
  'animated-svg',
  'component',
]

/** Formats that keep the movement: they need a page with animations. */
export const ANIMATED_FORMATS = ['gif', 'webp', 'mp4', 'animated-svg'] as const
export type AnimatedExportFormat = (typeof ANIMATED_FORMATS)[number]

export const isAnimatedFormat = (format: string): format is AnimatedExportFormat =>
  (ANIMATED_FORMATS as readonly string[]).includes(format)

/** The end of a format's file names, from the artboard's name on: `home` + `-animated.svg`. */
export function exportEnding(format: ExportFormat): string {
  if (format === 'animated-svg') return '-animated.svg'
  if (format === 'component') return '-component.html'
  return `.${format}`
}

export const EXPORT_MIME: Record<ExportFormat | 'zip', string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  html: 'text/html',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  'animated-svg': 'image/svg+xml',
  component: 'text/html',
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

/** The extensions of exported files (a zip holds several). */
export const EXPORT_EXTENSIONS = ['png', 'svg', 'pdf', 'html', 'gif', 'webp', 'mp4', 'zip'] as const

/**
 * The rule for a file name taken already: `count` 1 is `name`, then `-2`, `-3`… before the
 * extension (`home@2x.png`, `home@2x-2.png`).
 */
export function numberedName(name: string, count: number): string {
  if (count <= 1) return name
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)}-${count}${name.slice(dot)}` : `${name}-${count}`
}

/** `names` made unique by adding `-2`, `-3`… to repeats (compared without case). */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    let candidate = name
    for (let count = 2; used.has(candidate.toLowerCase()); count++) {
      candidate = numberedName(name, count)
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}

/**
 * `name` when it is a file name an export may have: letters, digits, spaces, `.`, `_`, `-` and
 * `@` (`home@2x.png`), no folder, not hidden, no `..`, at most 120 characters, ending in one of
 * {@link EXPORT_EXTENSIONS}. Undefined otherwise.
 */
export function exportFileName(name: unknown): string | undefined {
  if (typeof name !== 'string' || name.length > 120) return undefined
  const extension = /^[A-Za-z0-9][A-Za-z0-9 ._@-]*\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase()
  if (!extension || !(EXPORT_EXTENSIONS as readonly string[]).includes(extension)) return undefined
  if (name.includes('..') || name.trim() !== name) return undefined
  return name
}

/**
 * Whether `path` names a place outside the project: absolute (`/Users/ana`, `C:\Users\ana`,
 * `\\server\share`) or in the home folder (`~`, `~/Desktop`).
 */
export function isOutsidePath(path: string): boolean {
  return /^(\/|~(?:$|[/\\])|[a-z]:[/\\]|\\\\)/i.test(path.trim())
}

/** The extension of a file name, lower case, without the dot (`''` without one). */
export function extensionOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : ''
}

/** Extensions of files canvas_export does not write: such a path is a file asked for, not a folder. */
const OTHER_FILE_EXTENSIONS = [
  'jpg',
  'jpeg',
  'avif',
  'heic',
  'bmp',
  'tif',
  'tiff',
  'txt',
  'md',
  'json',
  'doc',
  'docx',
]

/** Where canvas_export writes: a folder of the project, or a folder or file outside it. */
export type ExportDestination =
  | { kind: 'project'; folder: string }
  | { kind: 'folder'; path: string }
  | { kind: 'file'; path: string }

/**
 * Where an export goes, from the `path` an agent passed: nothing, or a relative folder, is a
 * folder of the project ({@link exportFolder}); an absolute or `~` path is outside it, a file
 * when it ends in an export extension (which must be `format`'s: `.png` for PNG) and a folder
 * otherwise. Pure: whether the folder exists is the writer's check. Throws with the reason.
 */
export function exportDestination(
  path: string | undefined,
  format: ExportFormat,
): ExportDestination {
  if (typeof path !== 'string' || !isOutsidePath(path)) {
    return { kind: 'project', folder: exportFolder(path) }
  }
  const trimmed = path.trim()
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses.
  if (/[\u0000-\u001f]/.test(trimmed)) {
    throw new Error(`The path "${path}" has characters a file name cannot have.`)
  }
  const parts = trimmed.split(/[/\\]/)
  if (parts.some((part) => part === '..')) {
    throw new Error(`The path "${path}" has "..": pass the folder itself, such as "~/Desktop".`)
  }
  const extension = extensionOf(trimmed)
  const own = extensionOf(`x${exportEnding(format)}`)
  if (OTHER_FILE_EXTENSIONS.includes(extension)) {
    throw new Error(
      `The file "${path}" ends in .${extension}, which canvas_export does not write: name it .${own}, or pass a folder.`,
    )
  }
  if (!(EXPORT_EXTENSIONS as readonly string[]).includes(extension)) {
    return { kind: 'folder', path: trimmed.replace(/(?<=.)[/\\]+$/, '') }
  }
  if (extension !== own) {
    throw new Error(
      `The file "${path}" ends in .${extension}, but the format is ${format}: name it .${own}, or pass a folder.`,
    )
  }
  if ((parts.at(-1) ?? '').startsWith('.')) {
    throw new Error(`The file name in "${path}" must not start with a dot.`)
  }
  return { kind: 'file', path: trimmed }
}

/** `name` in the folder `folder` (outside the project), with the folder's own separator. */
export function joinOutside(folder: string, name: string): string {
  const windows = /^([a-z]:\\|\\\\)/i.test(folder) && !folder.includes('/')
  const separator = windows ? '\\' : '/'
  return `${folder.replace(/[/\\]+$/, '')}${separator}${name}`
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
