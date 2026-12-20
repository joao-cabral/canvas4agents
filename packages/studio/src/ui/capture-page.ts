// What the Studio in a chat draws for the agent's `canvas_capture`: the artboard's HTML and page
// width, from the canvas when it shows that file (with edits not saved yet), else from the backend.
import { artboardWidth, type CanvasEditor } from 'canvas4agents/react'
import type { StudioApi, StudioCaptureRequest } from '../api.js'

type Editor = Pick<CanvasEditor, 'artboards' | 'viewport' | 'htmlOf'>

/** The page to capture (`html`, `width` in px) of the request, wherever its file is. */
export async function capturePage(
  api: Pick<StudioApi, 'state' | 'readArtboard'>,
  project: string,
  editor: Editor,
  shownFile: string,
  request: Pick<StudioCaptureRequest, 'file' | 'id'>,
): Promise<{ html: string; width: number }> {
  const shown = request.file === shownFile && editor.artboards.find((a) => a.id === request.id)
  if (shown) {
    return { html: editor.htmlOf(request.id), width: artboardWidth(shown.width, editor.viewport) }
  }
  let state: Awaited<ReturnType<StudioApi['state']>>
  try {
    state = await api.state(project, request.file, { only: true })
  } catch (error) {
    throw new Error(`Capture failed while reading the file "${request.file}": ${messageOf(error)}`)
  }
  const listed = state.projects.find((entry) => entry.key === project)
  if (!listed || listed.file.slug !== request.file) {
    throw new Error(`Capture failed: the project has no canvas file "${request.file}".`)
  }
  const artboard = listed.artboards.find((entry) => entry.id === request.id)
  if (!artboard) {
    throw new Error(
      `Capture failed: the file "${listed.file.name}" has no artboard "${request.id}".`,
    )
  }
  let read: Awaited<ReturnType<StudioApi['readArtboard']>>
  try {
    read = await api.readArtboard(listed.file.key, request.id)
  } catch (error) {
    throw new Error(`Capture failed while reading the artboard's HTML: ${messageOf(error)}`)
  }
  if (!read) throw new Error(`Capture failed: the artboard "${artboard.name}" has no HTML.`)
  // Another file than the one shown: its page at the artboard's own width.
  return { html: read.html, width: artboardWidth(artboard.width, 'desktop') }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
