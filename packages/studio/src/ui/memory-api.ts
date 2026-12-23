// The Studio's backend kept in memory: for a page without a server (an online demo) and for tests.
// Same rules as the server: versions are content hashes, a save from a stale version is a
// conflict, "Keep this" puts the other proposals in a trash that Undo empties back.
import { DEFAULT_MAX_INSERT_HTML } from 'canvas4agents'
import {
  ArrangeError,
  arrange,
  artboardStyles,
  cleanCaption,
  contentVersion,
  DEFAULT_COMPONENTS_COLLECTION,
  type DesignFinding,
  layoutVersion,
  type Platform,
  readComponents,
  screenOf,
} from 'canvas4agents/agent'
import {
  type CanvasComment,
  type KeptProposal,
  keepProposal,
  restoreProposals,
} from 'canvas4agents/react'
import type {
  StudioApi,
  StudioArrangeResult,
  StudioArtboard,
  StudioComponent,
  StudioFile,
  StudioKeepResult,
  StudioProject,
  StudioSaveResult,
  StudioState,
} from '../api.js'
import { BLANK_ARTBOARD } from '../api.js'

export type MemoryArtboardInput = {
  id: string
  name: string
  html: string
  group?: string
  width?: number
  /** Its row in the file's layout, and the column it is anchored to. */
  row?: string
  column?: number
  /** What this proposal changes, and the id of the current design it is for. */
  caption?: string
  basedOn?: string
  platform?: Platform
  /** The screen's name, shared by its versions for other platforms, which start up to date. */
  screen?: string
  /** Design-check findings to show on it (`file` and `artboard` are filled in). */
  findings?: readonly Omit<DesignFinding, 'file' | 'artboard'>[]
}

export type MemoryStudioOptions = {
  projects: readonly {
    key?: string
    name: string
    directory?: string
    files: readonly {
      name: string
      artboards: readonly MemoryArtboardInput[]
      /** Comments already pinned to the file's artboards. */
      comments?: readonly CanvasComment[]
    }[]
  }[]
}

type Artboard = Omit<StudioArtboard, 'version'> & {
  html: string
  findings?: readonly Omit<DesignFinding, 'file' | 'artboard'>[]
}
type FileEntry = StudioFile & {
  artboards: Artboard[]
  comments: unknown[]
  trash: Map<string, KeptProposal<Artboard>>
}
type Project = { key: string; name: string; directory: string; files: FileEntry[]; open: string }

/** Lowercase letters, digits and dashes. */
function slug(text: string, fallback: string): string {
  const value = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
    .replace(/-$/, '')
  return value || fallback
}

function unique(base: string, taken: (value: string) => boolean): string {
  let value = base
  for (let count = 2; taken(value); count++) value = `${base}-${count}`
  return value
}

const fileView = (file: FileEntry): StudioFile => ({
  key: file.key,
  slug: file.slug,
  name: file.name,
})

const artboardView = ({ html, findings: _findings, ...artboard }: Artboard): StudioArtboard => ({
  ...artboard,
  version: contentVersion(html),
})

/**
 * {@link StudioApi} in memory, seeded with projects of files of artboards. Nothing is saved: a
 * reload starts from the seed again. It has no agent activity.
 *
 * ```ts
 * const api = memoryStudioApi({
 *   projects: [{ name: 'Demo', files: [{ name: 'Main', artboards: [{ id: 'home', name: 'Home', html }] }] }],
 * })
 * mountStudio(element, { api })
 * ```
 */
export function memoryStudioApi(options: MemoryStudioOptions): StudioApi {
  let clock = 0
  const now = () => Date.now() + clock++
  const projects: Project[] = []
  let fileCount = 0

  const makeFile = (project: Project, name: string, artboards: Artboard[]): FileEntry => {
    const fileSlug = unique(slug(name, 'file'), (value) =>
      project.files.some((file) => file.slug === value),
    )
    return {
      key: `${project.key}-${fileSlug}-${++fileCount}`,
      slug: fileSlug,
      name,
      artboards,
      comments: [],
      trash: new Map(),
    }
  }

  for (const seed of options.projects) {
    const key = unique(seed.key ?? slug(seed.name, 'project'), (value) =>
      projects.some((project) => project.key === value),
    )
    const project: Project = {
      key,
      name: seed.name,
      directory: seed.directory ?? '',
      files: [],
      open: '',
    }
    for (const file of seed.files.length ? seed.files : [{ name: 'Main', artboards: [] }]) {
      const entry = makeFile(
        project,
        file.name,
        file.artboards.map((artboard) => ({
          id: artboard.id,
          name: artboard.name,
          html: artboard.html,
          createdAt: now(),
          ...(artboard.group ? { group: artboard.group } : {}),
          ...(artboard.width ? { width: artboard.width } : {}),
          ...(artboard.row ? { row: artboard.row } : {}),
          ...(artboard.column ? { column: artboard.column } : {}),
          ...(artboard.caption ? { caption: artboard.caption } : {}),
          ...(artboard.basedOn ? { basedOn: artboard.basedOn } : {}),
          ...(artboard.platform ? { platform: artboard.platform } : {}),
          ...(artboard.screen
            ? { screen: artboard.screen, synced: contentVersion(artboard.html) }
            : {}),
          ...(artboard.findings?.length ? { findings: artboard.findings } : {}),
        })),
      )
      if (file.comments) entry.comments = structuredClone([...file.comments])
      project.files.push(entry)
    }
    project.open = project.files[0]?.slug ?? ''
    projects.push(project)
  }

  const projectOf = (key: string) => {
    const project = projects.find((entry) => entry.key === key)
    if (!project) throw new Error(`No project "${key}".`)
    return project
  }
  const fileBySlug = (project: Project, fileSlug: string) => {
    const file = project.files.find((entry) => entry.slug === fileSlug)
    if (!file) throw new Error(`No canvas file "${fileSlug}".`)
    return file
  }
  const fileOf = (key: string) => {
    for (const project of projects) {
      const file = project.files.find((entry) => entry.key === key)
      if (file) return file
    }
    throw new Error(`No canvas file "${key}".`)
  }
  const artboardOf = (file: FileEntry, id: string) => {
    const artboard = file.artboards.find((entry) => entry.id === id)
    if (!artboard) throw new Error(`No artboard "${id}".`)
    return artboard
  }
  const newId = (file: FileEntry, name: string, group?: string) =>
    unique(slug(group ? `${group} ${name}` : name, 'artboard'), (value) =>
      file.artboards.some((artboard) => artboard.id.toLowerCase() === value),
    )

  /** A short hash (FNV-1a): changes when the saved comments do. */
  const versionOf = (text: string) => {
    let hash = 0x811c9dc5
    for (let index = 0; index < text.length; index++) {
      hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)
    }
    return (hash >>> 0).toString(16)
  }
  const projectView = (project: Project, fileSlug?: string | null): StudioProject => {
    const shown =
      project.files.find((file) => file.slug === fileSlug) ??
      project.files.find((file) => file.slug === project.open) ??
      (project.files[0] as FileEntry)
    const findings = Object.fromEntries(
      shown.artboards.flatMap((artboard) =>
        artboard.findings?.length
          ? [
              [
                artboard.id,
                artboard.findings.map((finding) => ({
                  ...finding,
                  file: shown.slug,
                  artboard: artboard.id,
                })),
              ],
            ]
          : [],
      ),
    )
    return {
      key: project.key,
      name: project.name,
      directory: project.directory,
      file: fileView(shown),
      files: project.files.map((file) => ({ ...fileView(file), count: file.artboards.length })),
      artboards: shown.artboards.map(artboardView),
      ...(Object.keys(findings).length ? { findings } : {}),
      commentsVersion: versionOf(JSON.stringify(shown.comments)),
    }
  }

  return {
    async state(project, file, scope) {
      const listed = scope?.only
        ? projects.filter((entry) => entry.key === (project ?? projects[0]?.key))
        : projects
      const state: StudioState = {
        hubPort: null,
        hubError: null,
        projects: listed.map((entry) =>
          projectView(entry, entry.key === project ? file : undefined),
        ),
      }
      return structuredClone(state)
    },

    async createFile(key, input) {
      const project = projectOf(key)
      const source = input.from ? fileBySlug(project, input.from) : undefined
      const wanted = input.name?.trim().slice(0, 200)
      const taken = (name: string) =>
        project.files.some((file) => file.name.toLowerCase() === name.toLowerCase())
      if (wanted && !source && taken(wanted)) throw new Error(`A file is named "${wanted}".`)
      let name = wanted || (source ? `${source.name} copy` : 'Untitled')
      const base = name
      for (let count = 2; !wanted && taken(name); count++) name = `${base} ${count}`
      const file = makeFile(
        project,
        name,
        (source?.artboards ?? []).map((artboard) => ({ ...artboard, createdAt: now() })),
      )
      if (source) file.comments = structuredClone(source.comments)
      const at = source ? project.files.indexOf(source) : -1
      project.files.splice(at < 0 ? project.files.length : at + 1, 0, file)
      return fileView(file)
    },

    async renameFile(key, fileSlug, name) {
      const project = projectOf(key)
      const file = fileBySlug(project, fileSlug)
      const trimmed = name.trim().slice(0, 200)
      if (!trimmed) throw new Error('A name is required.')
      const other = project.files.find(
        (entry) => entry !== file && entry.name.toLowerCase() === trimmed.toLowerCase(),
      )
      if (other) throw new Error(`Another file is named "${other.name}".`)
      file.name = trimmed
      return fileView(file)
    },

    async deleteFile(key, fileSlug) {
      const project = projectOf(key)
      const file = fileBySlug(project, fileSlug)
      if (project.files.length < 2) throw new Error('A canvas needs one file; this is the last.')
      project.files = project.files.filter((entry) => entry !== file)
      if (project.open === fileSlug) project.open = project.files[0]?.slug ?? ''
    },

    async openFile(key, fileSlug) {
      const project = projectOf(key)
      project.open = fileBySlug(project, fileSlug).slug
    },

    async readArtboard(key, id) {
      const artboard = fileOf(key).artboards.find((entry) => entry.id === id)
      return artboard ? { html: artboard.html, version: contentVersion(artboard.html) } : undefined
    },

    async saveArtboard(key, id, html, baseVersion, seen): Promise<StudioSaveResult> {
      const artboard = fileOf(key).artboards.find((entry) => entry.id === id)
      if (!artboard) return { status: 'gone' }
      const version = contentVersion(artboard.html)
      if (version !== baseVersion && !seen.includes(version)) {
        return { status: 'conflict', version, html: artboard.html }
      }
      artboard.html = html
      return { status: 'ok', version: contentVersion(html) }
    },

    async createArtboard(key, input) {
      const file = fileOf(key)
      const source = input.from ? artboardOf(file, input.from) : undefined
      const name = input.name?.trim().slice(0, 200) || (source ? `${source.name} copy` : 'Untitled')
      const artboard: Artboard = {
        id: newId(file, name, source?.group),
        name,
        html: source?.html ?? input.html ?? BLANK_ARTBOARD,
        createdAt: now(),
        ...(source?.group ? { group: source.group } : {}),
        ...(source?.width ? { width: source.width } : {}),
        ...(source?.caption ? { caption: source.caption } : {}),
        ...(source?.basedOn ? { basedOn: source.basedOn } : {}),
        ...(source?.platform ? { platform: source.platform } : {}),
      }
      const at = source ? file.artboards.indexOf(source) : -1
      file.artboards.splice(at < 0 ? file.artboards.length : at + 1, 0, artboard)
      return artboardView(artboard)
    },

    async renameArtboard(key, id, name) {
      const artboard = artboardOf(fileOf(key), id)
      const trimmed = name.trim().slice(0, 200)
      if (!trimmed) throw new Error('A name is required.')
      artboard.name = trimmed
      return artboardView(artboard)
    },

    async syncScreen(key, id) {
      const file = fileOf(key)
      const artboard = artboardOf(file, id)
      const members = screenOf(file.artboards, id)?.members
      if (!members) throw new Error(`"${artboard.name}" has no other version.`)
      for (const member of members) {
        member.synced = contentVersion(member.html)
        delete member.matches
      }
      return artboardView(artboard)
    },

    async captionArtboard(key, id, caption) {
      const artboard = artboardOf(fileOf(key), id)
      const text = cleanCaption(caption)
      if (text) artboard.caption = text
      else delete artboard.caption
      return artboardView(artboard)
    },

    async deleteArtboard(key, id) {
      const file = fileOf(key)
      file.artboards = file.artboards.filter((artboard) => artboard.id !== id)
    },

    async keepProposal(key, id, options): Promise<StudioKeepResult> {
      const file = fileOf(key)
      const kept = artboardOf(file, id)
      if (!kept.group) throw new Error(`"${kept.name}" is not a proposal.`)
      const done = keepProposal(file.artboards, id, options)
      if (!done) throw new Error(`"${kept.name}" has no other proposal.`)
      const trash = `trash-${now().toString(36)}`
      const { replaced, removed } = done.result
      file.trash.set(trash, done.result)
      file.artboards = done.artboards
      return {
        kept: { id: kept.id, name: kept.name, group: kept.group },
        removed: removed
          .filter(({ artboard }) => artboard !== replaced)
          .map(({ artboard }) => ({ id: artboard.id, name: artboard.name })),
        ...(replaced ? { replaced: { id: replaced.id, name: replaced.name } } : {}),
        trash,
      }
    },

    async restoreProposals(key, trash) {
      const file = fileOf(key)
      const entry = file.trash.get(trash)
      if (!entry) throw new Error('Nothing to restore.')
      file.trash.delete(trash)
      const before = new Set(file.artboards.map((artboard) => artboard.id))
      file.artboards = restoreProposals(file.artboards, entry)
      return {
        restored: file.artboards
          .map((artboard) => artboard.id)
          .filter((artboardId) => !before.has(artboardId)),
      }
    },

    async arrange(key, moves, baseVersion): Promise<StudioArrangeResult> {
      const file = fileOf(key)
      const current = layoutVersion(file.artboards)
      if (current === baseVersion) {
        try {
          file.artboards = arrange(file.artboards, moves)
        } catch (error) {
          throw error instanceof ArrangeError ? new Error(error.message) : error
        }
      }
      return structuredClone({
        status: current === baseVersion ? 'ok' : 'conflict',
        version: layoutVersion(file.artboards),
        artboards: file.artboards.map(artboardView),
      })
    },

    async comments(key) {
      return structuredClone(fileOf(key).comments)
    },

    async saveComments(key, comments) {
      fileOf(key).comments = structuredClone([...comments])
    },

    async components(key) {
      const project = projectOf(key)
      const file = project.files.find(
        (entry) => entry.name.toLowerCase() === DEFAULT_COMPONENTS_COLLECTION.toLowerCase(),
      )
      const list = file
        ? await readComponents({
            list: async () => file.artboards,
            get: async (id) => file.artboards.find((artboard) => artboard.id === id),
          })
        : []
      const components: StudioComponent[] = list.map((component) => ({
        name: component.name,
        variants: component.variants.map((variant) => ({ ...variant })),
      }))
      const styles = Object.fromEntries(
        (file?.artboards ?? []).map((artboard) => [artboard.id, artboardStyles(artboard.html)]),
      )
      return {
        file: file ? fileView(file) : null,
        limit: DEFAULT_MAX_INSERT_HTML,
        components,
        styles,
      }
    },
  }
}
