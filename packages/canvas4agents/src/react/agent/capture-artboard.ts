import { type LiveCapture, type LiveRect, toBase64 } from '../../agent/live.js'
import type { ArtboardChannel } from '../../channel.js'
import {
  ArtboardFrameError,
  type ExportFrameOptions,
  withArtboardFrame,
} from '../../export/frame.js'
import type { ArtboardThumbnail } from '../../protocol.js'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Sends a bridge command, waking the artboard (and waiting for a reload) when needed. */
async function sendAwake(
  editor: () => CanvasEditor,
  id: string,
  command: Parameters<CanvasEditor['send']>[1],
) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const current = editor()
    if (!current.handles.current.has(id)) current.selectArtboard(id)
    const result = await current.send(id, command)
    if (result?.ok) return result
    if (result && !['not_ready', 'reloaded', 'busy'].includes(result.error ?? '')) {
      throw new Error(`The artboard answered ${result.error ?? 'an error'}.`)
    }
    await sleep(250)
  }
  throw new Error('The artboard did not load in time.')
}

/**
 * An image of an artboard as the editor renders it now (the bridge's `thumbnail`), `width` px wide
 * (default 1024), cropped to `rect` (page px) when given: what `canvas_capture` returns. `editor`
 * gives the current editor (it changes while the artboard wakes).
 */
export async function captureArtboard(
  editor: () => CanvasEditor,
  id: string,
  { rect, width }: { rect?: LiveRect; width?: number } = {},
): Promise<LiveCapture> {
  const result = await sendAwake(editor, id, {
    type: 'thumbnail',
    width: width ?? 1024,
    maxHeight: 4096,
    settle: true,
  })
  if (!result.thumbnail) throw new Error('The artboard sent no image.')
  return toCapture(result.thumbnail, rect)
}

/**
 * The bridge's image as a capture, cropped to `rect` (page px) when given. Exported for tests.
 */
export async function toCapture(
  thumbnail: ArtboardThumbnail,
  rect?: LiveRect,
): Promise<LiveCapture> {
  let blob = thumbnail.blob
  let size = { width: thumbnail.width, height: thumbnail.height }
  if (rect) {
    const scale = thumbnail.width / thumbnail.pageWidth
    const bitmap = await createImageBitmap(blob)
    const sx = Math.max(0, Math.round(rect.x * scale))
    const sy = Math.max(0, Math.round(rect.y * scale))
    const sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(rect.width * scale)))
    const sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(rect.height * scale)))
    if (sx >= bitmap.width || sy >= bitmap.height) {
      throw new Error('`rect` is outside the captured part of the page.')
    }
    const canvas = document.createElement('canvas')
    canvas.width = sw
    canvas.height = sh
    canvas.getContext('2d')?.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh)
    bitmap.close()
    blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((out) => (out ? resolve(out) : reject(new Error('Crop failed.'))), 'image/png'),
    )
    size = { width: sw, height: sh }
  }
  // Too tall for one image: the page's top only. Said in the result, so a caller knows.
  const cropped =
    !rect && thumbnail.fullHeight !== undefined && thumbnail.fullHeight > thumbnail.pageHeight + 1
  return {
    data: toBase64(new Uint8Array(await blob.arrayBuffer())),
    mimeType: blob.type || 'image/png',
    ...size,
    ...(cropped ? { pageHeight: thumbnail.fullHeight, shownHeight: thumbnail.pageHeight } : {}),
  }
}

const FRAME_GAP = 8
const FRAME_LABEL = 20
const SHEET_MAX_HEIGHT = 4096

/** The page at each time, one labelled frame per time in a grid, `width` px wide at most. */
async function captureFrames(
  channel: ArtboardChannel,
  times: readonly number[],
  { rect, width = 1024 }: { rect?: LiveRect | undefined; width?: number | undefined },
): Promise<LiveCapture> {
  const state = await channel.send({ type: 'motion' })
  const frames: { bitmap: ImageBitmap; crop: LiveRect }[] = []
  try {
    for (const time of times) {
      const result = await channel.send({
        type: 'thumbnail',
        width: 1024,
        maxHeight: SHEET_MAX_HEIGHT,
        settle: true,
        time,
      })
      if (!result.ok || !result.thumbnail) {
        throw new Error(
          `The frame at ${time} ms could not be drawn (${result.error ?? 'no image'}).`,
        )
      }
      const bitmap = await createImageBitmap(result.thumbnail.blob)
      const scale = result.thumbnail.width / result.thumbnail.pageWidth
      const x = Math.round((rect?.x ?? 0) * scale)
      const y = Math.round((rect?.y ?? 0) * scale)
      if (x >= bitmap.width || y >= bitmap.height) {
        bitmap.close()
        throw new Error('`rect` is outside the captured part of the page.')
      }
      frames.push({
        bitmap,
        crop: {
          x,
          y,
          width: Math.max(1, Math.min(bitmap.width - x, Math.round((rect?.width ?? 1e6) * scale))),
          height: Math.max(
            1,
            Math.min(bitmap.height - y, Math.round((rect?.height ?? 1e6) * scale)),
          ),
        },
      })
    }
    // The page may grow while it animates: every cell takes the largest frame.
    const cropWidth = Math.max(...frames.map((frame) => frame.crop.width))
    const cropHeight = Math.max(...frames.map((frame) => frame.crop.height))
    const columns = Math.min(frames.length, cropWidth > cropHeight * 1.5 ? 2 : 4)
    const rows = Math.ceil(frames.length / columns)
    const scale = Math.min(
      1,
      (width - FRAME_GAP * (columns - 1)) / columns / cropWidth,
      (SHEET_MAX_HEIGHT / rows - FRAME_LABEL - FRAME_GAP) / cropHeight,
    )
    const cellWidth = Math.max(1, Math.floor(cropWidth * scale))
    const cellHeight = Math.max(1, Math.floor(cropHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = cellWidth * columns + FRAME_GAP * (columns - 1)
    canvas.height = (cellHeight + FRAME_LABEL) * rows + FRAME_GAP * (rows - 1)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser cannot draw the frames.')
    context.fillStyle = '#27272a'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.font = '12px ui-monospace, monospace'
    context.textBaseline = 'middle'
    for (const [index, { bitmap, crop }] of frames.entries()) {
      const left = (index % columns) * (cellWidth + FRAME_GAP)
      const top = Math.floor(index / columns) * (cellHeight + FRAME_LABEL + FRAME_GAP)
      context.fillStyle = '#f4f4f5'
      context.fillText(`${times[index]} ms`, left + 4, top + FRAME_LABEL / 2)
      context.drawImage(
        bitmap,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        left,
        top + FRAME_LABEL,
        crop.width * scale,
        crop.height * scale,
      )
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (out) => (out ? resolve(out) : reject(new Error('The frames could not be encoded.'))),
        'image/png',
      ),
    )
    return {
      data: toBase64(new Uint8Array(await blob.arrayBuffer())),
      mimeType: blob.type || 'image/png',
      width: canvas.width,
      height: canvas.height,
      motion: {
        times: [...times],
        count: state.motion?.count ?? 0,
        duration: state.motion?.duration ?? 0,
        infinite: state.motion?.infinite ?? false,
      },
    }
  } finally {
    for (const { bitmap } of frames) bitmap.close()
  }
}

/**
 * An image of an artboard's page drawn in a throwaway hidden frame (the canvas's sandbox, CSP and
 * bridge): what `canvas_capture` returns, whatever the canvas shows (another file, an artboard
 * asleep as a still or off screen). `page.width` is the page's width in px; `width` the image's
 * (default 1024); with `times` (ms), one frame of its animations per time, in one image. The
 * error says the step that failed: loading the page or drawing it.
 */
export async function captureArtboardPage(
  page: Pick<ExportFrameOptions, 'html' | 'width' | 'viewportHeight' | 'bridge' | 'timeoutMs'>,
  { rect, width, times }: { rect?: LiveRect; width?: number; times?: readonly number[] } = {},
): Promise<LiveCapture> {
  try {
    return await withArtboardFrame(page, async (channel) => {
      if (times?.length) return captureFrames(channel, times, { rect, width })
      const result = await channel.send({
        type: 'thumbnail',
        width: width ?? 1024,
        maxHeight: 4096,
        settle: true,
      })
      if (!result.ok || !result.thumbnail) {
        throw new ArtboardFrameError(
          'render',
          `The page loaded but could not be drawn (${result.error ?? 'no image'}): web fonts or images it uses may be blocked in this host.`,
        )
      }
      return toCapture(result.thumbnail, rect)
    })
  } catch (error) {
    if (error instanceof ArtboardFrameError && error.step === 'load') {
      throw new Error(
        `Capture failed while loading the artboard's page: ${error.message} Its HTML may not run in this host's sandbox.`,
      )
    }
    throw error
  }
}
