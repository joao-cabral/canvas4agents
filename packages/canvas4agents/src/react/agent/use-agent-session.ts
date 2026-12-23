import { useEffect, useReducer, useRef, useState } from 'react'
import { type ActivityState, EMPTY_ACTIVITY, reduceActivity } from '../../agent/activity.js'
import {
  connectLiveSession,
  type LiveCapture,
  type LiveComment,
  type LiveDocument,
  type LiveExport,
  type LiveExportOptions,
  type LiveRect,
  type LiveSession,
  type LiveSource,
  type LiveStatus,
  toBase64,
} from '../../agent/live.js'
import { contentVersion } from '../../agent/version.js'
import { withArtboardFrame } from '../../export/frame.js'
import { exportEditorArtboards } from '../editor/export-artboards.js'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import { artboardWidth, viewHeight } from '../frame/viewport.js'
import type { CanvasComment } from '../types.js'
import { captureArtboard, captureArtboardPage } from './capture-artboard.js'

/** A page that takes longer to load is not measured: the agent's call waits for it. */
const CORNERS_TIMEOUT_MS = 5000

export type AgentSessionOptions = {
  editor: CanvasEditor
  /** Agent server (`canvas4agents-mcp --live`). Default `ws://localhost:4747`. */
  url?: string
  /** Connect only while `true`. Default `true`. */
  enabled?: boolean
  /**
   * Collection the artboards belong to (a canvas file, a page set), `[a-z0-9-]`. The agent then
   * sees them as `<collection>:<id>`; an app that shows one collection at a time passes the one
   * it shows. Default: none.
   */
  collection?: string
  /**
   * Key of the project the collection belongs to, when the app has several (folders whose files
   * may share a slug): the agent then tells this project's "main" from another's. Default: none.
   */
  project?: string
  /** Shares the comments with the agent and lets it reply (e.g. `useLocalComments()`). */
  comments?: {
    comments: readonly CanvasComment[]
    replyAsAssistant: (commentId: string, body: string) => void
  }
}

export type AgentSession = {
  status: LiveStatus | 'off'
  /**
   * What the agent is doing, as the server streams it: pass it to `AgentPresenceLayer` to show the
   * agent's cursor, its status and the artboards it is writing.
   */
  activity: ActivityState
  /** Why the agent server refused the editor (another protocol version), if it did. */
  error?: string
}

/**
 * Connects the canvas to a local agent server: publishes the open artboards (HTML and version),
 * applies the agent's writes as one undo step each (only when the artboard is still at the
 * version the agent read, so a hand edit is never overwritten), answers captures with the
 * bridge's `thumbnail` and draws the agent's PNG and SVG exports.
 *
 * ```tsx
 * const editor = useCanvasEditor({ artboards, copy, onChange: save })
 * const agent = useAgentSession({ editor, enabled: liveMode })
 * ```
 */
export function useAgentSession({
  editor,
  url,
  enabled = true,
  collection,
  project,
  comments,
}: AgentSessionOptions): AgentSession {
  const editorRef = useRef(editor)
  editorRef.current = editor
  const commentsRef = useRef(comments)
  commentsRef.current = comments
  // HTML the agent wrote last per artboard: the document is "edited by agent" while it matches.
  const agentHtml = useRef(new Map<string, string>())
  const versions = useRef(new Map<string, { html: string; version: string }>())
  const sessionRef = useRef<LiveSession | undefined>(undefined)
  const [status, setStatus] = useState<LiveStatus | 'off'>('off')
  const [error, setError] = useState<string>()
  const [activity, dispatch] = useReducer(reduceActivity, EMPTY_ACTIVITY)
  const hasComments = Boolean(comments)

  useEffect(() => {
    setError(undefined)
    if (!enabled) {
      setStatus('off')
      return
    }
    const inCollection = (options?: { collection?: string; project?: string }) =>
      (options?.collection ?? undefined) === (collection || undefined) &&
      (!options?.project || !project || options.project === project)

    const versionOf = (id: string, html: string) => {
      const cached = versions.current.get(id)
      if (cached?.html === html) return cached.version
      const version = contentVersion(html)
      versions.current.set(id, { html, version })
      return version
    }

    const documentOf = (id: string): LiveDocument | undefined => {
      const current = editorRef.current
      const artboard = current.artboards.find((entry) => entry.id === id)
      if (!artboard) return undefined
      const html = current.htmlOf(id)
      return {
        id,
        ...(collection ? { collection } : {}),
        ...(project ? { project } : {}),
        name: artboard.name,
        html,
        version: versionOf(id, html),
        editedBy: agentHtml.current.get(id) === html ? 'agent' : 'human',
      }
    }

    const capture = async (
      id: string,
      {
        rect,
        width,
        times,
        ...target
      }: {
        rect?: LiveRect
        width?: number
        times?: number[]
        collection?: string
        project?: string
      },
    ): Promise<LiveCapture> => {
      if (!inCollection(target) || !documentOf(id)) throw new Error(`No artboard "${id}".`)
      const options = { ...(rect ? { rect } : {}), ...(width ? { width } : {}) }
      if (times?.length) {
        // In a frame of its own: the animations the person is watching do not move.
        await editorRef.current.settle(id)
        const current = editorRef.current
        const artboard = current.artboards.find((entry) => entry.id === id)
        return captureArtboardPage(
          {
            html: current.htmlOf(id),
            width: artboardWidth(artboard?.width, current.viewport),
            viewportHeight: viewHeight(current.viewport),
            ...(current.bridge ? { bridge: current.bridge } : {}),
          },
          { ...options, times },
        )
      }
      return captureArtboard(() => editorRef.current, id, options)
    }

    // Drawn in a throwaway frame (`canvas4agents/export`): the canvas is not woken or moved.
    const exportFile = async (
      id: string,
      {
        format,
        scale,
        nodeId,
        transparent,
        ...target
      }: LiveExportOptions & { collection?: string; project?: string },
    ): Promise<LiveExport> => {
      if (!inCollection(target) || !documentOf(id)) throw new Error(`No artboard "${id}".`)
      const file = await exportEditorArtboards(
        editorRef.current,
        [{ artboardId: id, ...(nodeId !== undefined ? { path: nodeId } : {}) }],
        {
          name: id,
          format,
          scale: scale === 1 ? 1 : 2,
          ...(transparent ? { transparent: true } : {}),
        },
      )
      return {
        data: toBase64(file.data),
        mimeType: file.mimeType,
        width: file.width ?? 0,
        height: file.height ?? 0,
        pageWidth: file.pageWidth ?? 0,
        pageHeight: file.pageHeight ?? 0,
        ...(file.missing?.length ? { missing: file.missing } : {}),
        ...(file.duration ? { duration: file.duration } : {}),
      }
    }

    // The page as it was written, in a frame of its own: the canvas may not show it yet.
    const corners: NonNullable<LiveSource['corners']> = async ({ html, id, width, ...target }) => {
      const current = editorRef.current
      const artboard = inCollection(target)
        ? current.artboards.find((entry) => entry.id === id)
        : undefined
      return withArtboardFrame(
        {
          html,
          width: width ?? artboardWidth(artboard?.width, current.viewport),
          viewportHeight: viewHeight(current.viewport),
          timeoutMs: CORNERS_TIMEOUT_MS,
          ...(current.bridge ? { bridge: current.bridge } : {}),
        },
        async (channel) => (await channel.send({ type: 'corners' })).corners ?? [],
      )
    }

    const source: LiveSource = {
      ...(collection ? { shown: () => collection } : {}),
      ...(project ? { project: () => project } : {}),
      documents: () =>
        editorRef.current.artboards
          .map((artboard) => documentOf(artboard.id))
          .filter((document): document is LiveDocument => Boolean(document)),
      write: async (id, html, baseVersion, target) => {
        if (!inCollection(target) || !documentOf(id)) return { ok: false }
        // A text edit in progress only reaches the document when it ends: close it first, so the
        // version check sees it.
        await editorRef.current.settle(id)
        const before = documentOf(id)
        if (!before) return { ok: false }
        if (before.version !== baseVersion) return { ok: false, current: before }
        agentHtml.current.set(id, html)
        if (!editorRef.current.replace(id, html)) {
          agentHtml.current.delete(id)
          throw new Error('The editor refused the HTML (read-only, or over the size ceiling).')
        }
        // The artboard reloads: its element ids are gone, so is a selection in it.
        editorRef.current.setSelection((current) =>
          current?.artboardId === id ? undefined : current,
        )
        return { ok: true, version: versionOf(id, html) }
      },
      capture,
      export: exportFile,
      corners,
      ...(hasComments
        ? {
            comments: (): LiveComment[] =>
              (commentsRef.current?.comments ?? []).map((comment) => ({
                id: comment.id,
                documentId: comment.artboardId,
                ...(collection ? { collection } : {}),
                ...(project ? { project } : {}),
                nodeId: comment.path,
                target: { tag: comment.target.tag, text: comment.target.text },
                body: comment.body,
                authorName: comment.authorName,
                createdAt: comment.createdAt,
                resolved: Boolean(comment.resolvedAt),
                ...(comment.review || comment.fromReviewLink ? { fromReviewLink: true } : {}),
                replies: (comment.replies ?? []).map((reply) => ({
                  author: reply.author,
                  authorName: reply.authorName,
                  body: reply.body,
                })),
              })),
            replyComment: async (commentId: string, body: string) => {
              const adapter = commentsRef.current
              if (!adapter?.comments.some((comment) => comment.id === commentId)) return false
              adapter.replyAsAssistant(commentId, body)
              return true
            },
          }
        : {}),
    }

    const session = connectLiveSession({
      ...(url ? { url } : {}),
      source,
      onStatus: setStatus,
      onError: setError,
      onActivity: dispatch,
    })
    sessionRef.current = session
    setStatus(session.status)
    // With several tabs connected, the agent's requests go to the one a person used last.
    const focus = () => session.focus()
    const onVisible = () => {
      if (document.visibilityState === 'visible') focus()
    }
    window.addEventListener('focus', focus)
    window.addEventListener('pointerdown', focus, true)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', focus)
      window.removeEventListener('pointerdown', focus, true)
      document.removeEventListener('visibilitychange', onVisible)
      session.close()
      if (sessionRef.current === session) sessionRef.current = undefined
    }
  }, [enabled, url, hasComments, collection, project])

  // Every edit, undo or new artboard (and comment) goes out to the agent.
  const revision = editor.revision
  const artboards = editor.artboards
  const commentList = comments?.comments
  useEffect(() => {
    void revision
    void artboards
    void commentList
    sessionRef.current?.publish()
  }, [revision, artboards, commentList])

  return error ? { status, activity, error } : { status, activity }
}
