// What a host lists of a project for `@` mentions, a pill above a chat or an artboard picker: the
// files, the artboards (qualified by file) and the project's components, read from the files.
import { DEFAULT_MAX_INSERT_HTML } from 'canvas4agents'
import { type ActivityMessage, qualifyId, readComponents } from 'canvas4agents/agent'
import { COMPONENTS_FILE, type Project } from './project.js'

/** Artboards listed at most, files first to last: a picker filters these as people type. */
export const INDEX_ARTBOARDS = 200
/** Component variants listed at most, each with its reference HTML. */
export const INDEX_COMPONENTS = 60

export type ProjectIndex = {
  readonly key: string
  readonly name: string
  readonly directory: string
  /** The slug of the file the editor shows, else the one it showed last, else the first. */
  readonly file: string
  readonly files: readonly { slug: string; name: string; count: number }[]
  /** `id` is qualified (`<file>:<id>`). */
  readonly artboards: readonly { id: string; name: string; file: string; group?: string }[]
  /** `artboard` is qualified; `html` is cut at `limits.componentHtml`. */
  readonly components: readonly { name: string; variant: string; artboard: string; html: string }[]
  /** An agent turn that uses this project is running. */
  readonly busy: boolean
}

export type ProjectIndexOptions = {
  /** The file the editor shows now, when it shows one. */
  shown?: string
  busy?: boolean
  /** The components' file, by slug or name. Default "Components". */
  components?: string
  limits?: { artboards?: number; components?: number; componentHtml?: number }
}

/** The index of `project`, read from its files. */
export async function projectIndex(
  project: Project,
  options: ProjectIndexOptions = {},
): Promise<ProjectIndex> {
  const maxArtboards = options.limits?.artboards ?? INDEX_ARTBOARDS
  const maxComponents = options.limits?.components ?? INDEX_COMPONENTS
  const maxHtml = options.limits?.componentHtml ?? DEFAULT_MAX_INSERT_HTML
  await project.sync()
  const files = project.files()
  for (const file of files) await file.sync()
  const artboards: { id: string; name: string; file: string; group?: string }[] = []
  for (const file of files) {
    for (const artboard of file.list()) {
      if (artboards.length >= maxArtboards) break
      artboards.push({
        id: qualifyId(file.slug, artboard.id),
        name: artboard.name,
        file: file.slug,
        ...(artboard.group ? { group: artboard.group } : {}),
      })
    }
  }
  const library = project.file(options.components ?? COMPONENTS_FILE.slug)
  const components = (library?.list().length ? await readComponents(library.store()) : [])
    .flatMap((component) =>
      component.variants.map((variant) => ({
        name: component.name,
        variant: variant.variant,
        artboard: qualifyId(library?.slug, variant.artboard),
        html: variant.html.slice(0, maxHtml),
      })),
    )
    .slice(0, maxComponents)
  const shown = options.shown && project.file(options.shown) ? options.shown : project.defaultSlug()
  return {
    key: project.key,
    name: project.name,
    directory: project.directory,
    file: shown,
    files: files.map((file) => ({
      slug: file.slug,
      name: file.fileName,
      count: file.list().length,
    })),
    artboards,
    components,
    busy: Boolean(options.busy),
  }
}

/**
 * Whether an activity message changes the index: a turn started or ended, or a tool wrote
 * artboards (an end event of `create` or `edit` that worked).
 */
export function indexChanges(message: ActivityMessage): boolean {
  if (message.type === 'status') return true
  if (message.type !== 'agent') return false
  const { event } = message
  return (
    event.phase === 'end' &&
    event.ok === true &&
    (event.action === 'create' || event.action === 'edit')
  )
}
