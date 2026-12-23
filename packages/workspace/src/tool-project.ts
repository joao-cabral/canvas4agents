import type { ToolArtboard, ToolFile, ToolProject } from 'canvas4agents/agent'
import type { Artboard, CanvasFile } from './canvas-file.js'
import { findDesignContext } from './design-context.js'
import { writeFileAt, writeProjectFile } from './export-file.js'
import type { Project } from './project.js'

export type ToolProjectOptions = {
  /** A file's collection in the live editor. Default: its slug. */
  liveCollection?: (file: CanvasFile) => string
  /**
   * The design brief: `true` (default) reads DESIGN.md and PRODUCT.md at the project folder,
   * `false` leaves it out, a function gives your own (with `extra` for canvas_design_context).
   */
  designContext?: boolean | ToolProject['designContext']
  /**
   * Exports (canvas_export): `true` (default) writes them inside the project folder, `false`
   * leaves the tool out, a function writes them your way.
   */
  writeFile?: boolean | ToolProject['writeFile']
  /**
   * Exports outside the project, where the person asked (canvas_export's absolute or `~` path):
   * `true` (default, with {@link writeFile}) writes them on this machine (`writeFileAt`), `false`
   * keeps exports inside the project, a function writes them your way.
   */
  writeFileAt?: boolean | ToolProject['writeFileAt']
}

/**
 * A project on disk as the canvas tools' {@link ToolProject} (`createCanvasTools` in
 * `canvas4agents/agent`): files, artboards in their order, new artboards and files, comments.
 * Writes that reach a live editor are saved to the files too. Its files have a layout of rows
 * (canvas_arrange). Its `key` is the project's, so live
 * editors that show several projects (the Studio) are matched on the project as well as the file.
 */
const toolArtboard = (artboard: Artboard): ToolArtboard => ({
  id: artboard.id,
  name: artboard.name,
  ...(artboard.group ? { group: artboard.group } : {}),
  ...(artboard.row ? { row: artboard.row } : {}),
  ...(artboard.column ? { column: artboard.column } : {}),
  ...(artboard.caption ? { caption: artboard.caption } : {}),
  ...(artboard.basedOn ? { basedOn: artboard.basedOn } : {}),
  ...(artboard.platform ? { platform: artboard.platform } : {}),
  ...(artboard.screen ? { screen: artboard.screen } : {}),
  ...(artboard.synced ? { synced: artboard.synced } : {}),
  ...(artboard.matches ? { matches: artboard.matches } : {}),
})

export function toolProject(project: Project, options: ToolProjectOptions = {}): ToolProject {
  const cache = new WeakMap<CanvasFile, ToolFile>()
  const wrap = (file: CanvasFile): ToolFile => {
    let tool = cache.get(file)
    if (!tool) {
      tool = {
        slug: file.slug,
        get name() {
          return file.fileName
        },
        // It changes when the canvas moves.
        get location() {
          return file.root
        },
        store: file.store(),
        liveCollection: options.liveCollection?.(file) ?? file.slug,
        artboards: async () => {
          await file.sync()
          return file.list().map(toolArtboard)
        },
        create: async (inputs, group, place, versions) => {
          const created = await file.create(inputs, group, Date.now(), {
            ...(place ? { place } : {}),
            ...versions,
          })
          return created.map(toolArtboard)
        },
        arrange: async (moves, baseVersion) => {
          const result = await file.arrange(moves, { baseVersion })
          const artboards = result.artboards.map(toolArtboard)
          return result.ok ? { ok: true, artboards } : { ok: false, conflict: true, artboards }
        },
        save: async (id, html) => {
          await file.write(id, html, { editedBy: 'agent' })
        },
        syncScreen: (id, options) => file.syncScreen(id, options),
        setCaption: async (id, caption) => Boolean(await file.setCaption(id, caption)),
        comments: () => file.liveComments(),
        replyComment: (commentId, body) => file.replyComment(commentId, body),
      }
      cache.set(file, tool)
    }
    return tool
  }
  const brief = options.designContext ?? true
  const designContext =
    typeof brief === 'function'
      ? brief
      : brief
        ? () => findDesignContext(project.directory)
        : undefined
  const writes = options.writeFile ?? true
  const writeFile =
    typeof writes === 'function'
      ? writes
      : writes
        ? (relative: string, data: Uint8Array, write?: { overwrite?: boolean }) =>
            writeProjectFile(project.directory, relative, data, write)
        : undefined
  const outside = options.writeFileAt ?? Boolean(writeFile)
  const writeAt =
    typeof outside === 'function'
      ? outside
      : outside
        ? (target: string, data: Uint8Array, write?: { overwrite?: boolean; numbered?: boolean }) =>
            writeFileAt(target, data, write)
        : undefined
  return {
    key: project.key,
    canArrange: true,
    files: async () => {
      await project.sync()
      return project.files().map(wrap)
    },
    file: async (ref) => {
      await project.sync()
      const file = project.file(ref)
      return file ? wrap(file) : undefined
    },
    createFile: async (name) => wrap(await project.createFile(name)),
    defaultFile: async () => {
      await project.sync()
      return wrap(project.file(project.open) ?? (await project.recent()))
    },
    setOpen: async (slug) => {
      await project.setOpen(slug)
    },
    ...(designContext ? { designContext } : {}),
    ...(writeFile ? { writeFile } : {}),
    ...(writeAt ? { writeFileAt: writeAt } : {}),
  }
}
