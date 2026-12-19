import type { ToolFile, ToolProject } from 'canvas4agents/agent'
import type { CanvasFile } from './canvas-file.js'
import type { Project } from './project.js'

export type ToolProjectOptions = {
  /** A file's collection in the live editor. Default: its slug. */
  liveCollection?: (file: CanvasFile) => string
}

/**
 * A project on disk as the canvas tools' {@link ToolProject} (`createCanvasTools` in
 * `canvas4agents/agent`): files, artboards in their order, new artboards and files, comments.
 * Writes that reach a live editor are saved to the files too.
 */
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
        location: file.root,
        store: file.store(),
        liveCollection: options.liveCollection?.(file) ?? file.slug,
        artboards: async () => {
          await file.sync()
          return file.list().map((artboard) => ({
            id: artboard.id,
            name: artboard.name,
            ...(artboard.group ? { group: artboard.group } : {}),
          }))
        },
        create: async (inputs, group) => {
          const created = await file.create(inputs, group)
          return created.map((artboard) => ({
            id: artboard.id,
            name: artboard.name,
            ...(artboard.group ? { group: artboard.group } : {}),
          }))
        },
        save: async (id, html) => {
          await file.write(id, html, { editedBy: 'agent' })
        },
        comments: () => file.liveComments(),
      }
      cache.set(file, tool)
    }
    return tool
  }
  return {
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
  }
}
