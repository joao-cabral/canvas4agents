// Exports of a canvas editor's artboards: what the canvas shows (settled HTML, width on the screen
// shown, the `vh` it pins, its bridge options) handed to `canvas4agents/export`.
import {
  type ExportedFile,
  type ExportOptions,
  type ExportTarget,
  exportArtboards,
} from '../../export/export.js'
import { artboardWidth, viewHeight } from '../frame/viewport.js'
import type { CanvasEditor } from './use-canvas-editor.js'

type Editor = Pick<CanvasEditor, 'artboards' | 'viewport' | 'bridge' | 'settle'>

/** An artboard of the editor (or one of its elements, by path) as an export target. */
export async function editorExportTarget(
  editor: Editor,
  artboardId: string,
  path?: string,
): Promise<ExportTarget> {
  const artboard = editor.artboards.find((entry) => entry.id === artboardId)
  if (!artboard) throw new Error(`No artboard "${artboardId}".`)
  return {
    name: artboard.name,
    html: await editor.settle(artboardId),
    width: artboardWidth(artboard.width, editor.viewport),
    ...(path !== undefined ? { path } : {}),
  }
}

/** Exports artboards of the editor as one file (a ZIP, or one PDF, when there are several). */
export async function exportEditorArtboards(
  editor: Editor,
  items: readonly { artboardId: string; path?: string }[],
  options: Omit<ExportOptions, 'bridge' | 'viewportHeight'> & {
    name: string
    onProgress?: (done: number, total: number) => void
  },
): Promise<ExportedFile> {
  const targets: ExportTarget[] = []
  for (const item of items)
    targets.push(await editorExportTarget(editor, item.artboardId, item.path))
  return exportArtboards(targets, {
    ...options,
    viewportHeight: viewHeight(editor.viewport),
    ...(editor.bridge ? { bridge: editor.bridge } : {}),
  })
}
