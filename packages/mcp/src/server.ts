/// <reference types="node" />
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import {
  apply,
  type DocumentStore,
  describe,
  OPERATION_TYPES,
  type Operation,
  read,
} from 'canvas4agents/agent'
import { z } from 'zod'
import { type LiveHub, notConnected } from './live-hub.js'

export type CanvasMcpOptions = {
  store: DocumentStore
  /** Live editor: adds `capture` and the comment tools, and explains when no editor is open. */
  live?: LiveHub
  name?: string
  version?: string
  /** Refuses a document longer than this many characters after the operations. Default 400 KB. */
  maxHtmlBytes?: number
}

const DESCRIPTIONS = {
  list: 'List the HTML documents you can edit: id, name, version, size, and who edited each last ("human" or "agent").',
  read: 'Return the current HTML of a document exactly as saved now, including edits a person made by hand, and the `version` to send as `baseVersion` to apply_operations. HTML from earlier in the conversation may be stale: read or describe before editing and after a conflict. Never rewrite a document from memory.',
  describe:
    'Return a short outline of a document and its current `version`: one line per element with its id in brackets, tag, #id/.classes, useful attributes and short text. Use the ids as `nodeId` in apply_operations. Cheaper than read_document for finding targets; when the outline is truncated, describe a subtree with `root`.',
  apply: `Change part of a document. Operations run in order on its CURRENT HTML; everything you do not target, including a person's hand edits, stays byte for byte. All or nothing: if one operation fails, nothing is saved.

Target each element by \`selector\` (CSS: prefer #id, [data-*] or a class unique to it) or by \`nodeId\` (from describe_document). A target must match exactly one element unless \`all: true\`; otherwise nothing is saved and the error lists what matched.

Ops: replace (element → \`content\` HTML), setHtml (children → \`content\` HTML), setText (children → \`content\` as plain text), setAttributes (\`attributes\`; null removes one), remove, insertBefore / insertAfter / prepend / append (\`content\` HTML), appendCss (\`content\` CSS in a new <style> at the end of <head>; no target).

\`baseVersion\` is required: the version from your latest read_document or describe_document, or from your last successful apply_operations. Apply only the change that was asked. \`conflict\` = the document changed after that version (by hand when editedBy is "human"): nothing was saved; read it again and reapply only your change on the current HTML with the new version. Never resend older HTML: it would erase those edits.`,
  capture:
    'Return an image of a document as the editor renders it now; `rect` crops a part of the page (page px from the top-left). Use it to check a change visually.',
  listComments:
    'List the comments people pinned to elements in the editor: document, `nodeId` of the element, text and replies. Resolved ones are left out unless asked.',
  replyComment:
    'Reply to a comment as the assistant, e.g. to say what you changed for it. Apply the change with apply_operations first.',
} as const

const operationSchema = z.object({
  op: z.enum(OPERATION_TYPES),
  selector: z.string().max(2000).optional().describe('CSS selector of the target element.'),
  nodeId: z
    .string()
    .max(500)
    .optional()
    .describe('Element id from describe_document, e.g. "1.0.2".'),
  content: z
    .string()
    .optional()
    .describe(
      'HTML for replace/setHtml/insertBefore/insertAfter/prepend/append, plain text for setText, CSS for appendCss.',
    ),
  attributes: z
    .record(z.string(), z.string().nullable())
    .optional()
    .describe('setAttributes: name → value; null removes the attribute.'),
  all: z.boolean().optional().describe('Change every element the selector matches.'),
})

function json(value: unknown, isError = false): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], isError }
}

function failure(error: unknown): CallToolResult {
  return json({ error: error instanceof Error ? error.message : String(error) }, true)
}

/**
 * An MCP server over a {@link DocumentStore}: list, read, describe and apply operations with a
 * version check; with a live editor also capture and comments. Connect it to any transport.
 */
export function createCanvasMcpServer(options: CanvasMcpOptions): McpServer {
  const { store, live } = options
  const server = new McpServer({
    name: options.name ?? 'canvas4agents',
    version: options.version ?? '0.1.0',
  })

  const guard = async (task: () => Promise<CallToolResult>): Promise<CallToolResult> => {
    if (live && !live.connected) return json({ error: notConnected }, true)
    try {
      return await task()
    } catch (error) {
      return failure(error)
    }
  }

  server.registerTool(
    'list_documents',
    {
      title: 'List documents',
      description: DESCRIPTIONS.list,
      annotations: { readOnlyHint: true },
    },
    () => guard(async () => json({ documents: await store.list() })),
  )

  server.registerTool(
    'read_document',
    {
      title: 'Read a document',
      description: DESCRIPTIONS.read,
      inputSchema: { id: z.string().describe('Document id from list_documents.') },
      annotations: { readOnlyHint: true },
    },
    ({ id }) =>
      guard(async () => {
        const result = await read(store, id)
        return json(
          result.ok ? stripOk(result) : { error: result.error, message: result.message },
          !result.ok,
        )
      }),
  )

  server.registerTool(
    'describe_document',
    {
      title: 'Describe a document',
      description: DESCRIPTIONS.describe,
      inputSchema: {
        id: z.string().describe('Document id from list_documents.'),
        root: z.string().optional().describe('Outline only this element id and what is inside it.'),
        maxNodes: z.number().int().min(10).max(2000).optional().describe('Default 250.'),
        maxDepth: z.number().int().min(0).max(80).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ id, root, maxNodes, maxDepth }) =>
      guard(async () => {
        const document = await store.get(id)
        if (!document) return json({ error: 'not_found', message: `No document "${id}".` }, true)
        const outline = describe(document.html, {
          ...(root ? { root } : {}),
          ...(maxNodes ? { maxNodes } : {}),
          ...(maxDepth !== undefined ? { maxDepth } : {}),
        })
        const header = `id: ${document.id}\nversion: ${document.version}\neditedBy: ${document.editedBy}\nelements: ${outline.count}${outline.truncated ? ' (truncated)' : ''}`
        return { content: [{ type: 'text', text: `${header}\n\n${outline.text}` }] }
      }),
  )

  server.registerTool(
    'apply_operations',
    {
      title: 'Apply operations to a document',
      description: DESCRIPTIONS.apply,
      inputSchema: {
        id: z.string().describe('Document id.'),
        baseVersion: z.string().min(1).describe('Version you last read the document at.'),
        operations: z.array(operationSchema).min(1).max(50),
      },
      annotations: { destructiveHint: false, idempotentHint: false },
    },
    ({ id, baseVersion, operations }) =>
      guard(async () => {
        const result = await apply(store, id, operations as Operation[], {
          baseVersion,
          ...(options.maxHtmlBytes ? { maxHtmlBytes: options.maxHtmlBytes } : {}),
        })
        return json(result, result.status !== 'ok')
      }),
  )

  if (live) {
    server.registerTool(
      'capture',
      {
        title: 'Capture a document',
        description: DESCRIPTIONS.capture,
        inputSchema: {
          id: z.string().describe('Document id.'),
          rect: z
            .object({
              x: z.number().min(0),
              y: z.number().min(0),
              width: z.number().positive(),
              height: z.number().positive(),
            })
            .optional(),
          width: z
            .number()
            .int()
            .min(64)
            .max(1024)
            .optional()
            .describe('Image width. Default 1024.'),
        },
        annotations: { readOnlyHint: true },
      },
      ({ id, rect, width }) =>
        guard(async () => {
          if (!live.capabilities.capture) {
            return json({ error: 'This editor does not support capture.' }, true)
          }
          const image = await live.capture(id, {
            ...(rect ? { rect } : {}),
            ...(width ? { width } : {}),
          })
          return {
            content: [
              { type: 'image', data: image.data, mimeType: image.mimeType },
              { type: 'text', text: `${image.width}×${image.height} px` },
            ],
          }
        }),
    )

    server.registerTool(
      'list_comments',
      {
        title: 'List comments',
        description: DESCRIPTIONS.listComments,
        inputSchema: {
          documentId: z.string().optional().describe('Only the comments of this document.'),
          includeResolved: z.boolean().optional(),
        },
        annotations: { readOnlyHint: true },
      },
      ({ documentId, includeResolved }) =>
        guard(async () => {
          if (!live.capabilities.comments) {
            return json({ error: 'This editor does not share comments.' }, true)
          }
          const comments = live
            .comments()
            .filter((comment) => !documentId || comment.documentId === documentId)
            .filter((comment) => includeResolved || !comment.resolved)
          return json({ comments })
        }),
    )

    server.registerTool(
      'reply_comment',
      {
        title: 'Reply to a comment',
        description: DESCRIPTIONS.replyComment,
        inputSchema: {
          commentId: z.string(),
          body: z.string().min(1).max(4000),
        },
      },
      ({ commentId, body }) =>
        guard(async () => {
          if (!live.capabilities.comments) {
            return json({ error: 'This editor does not share comments.' }, true)
          }
          const ok = await live.replyComment(commentId, body)
          return json(
            ok ? { ok } : { error: 'not_found', message: `No comment "${commentId}".` },
            !ok,
          )
        }),
    )
  }

  return server
}

function stripOk<T extends { ok: true }>(result: T): Omit<T, 'ok'> {
  const { ok: _ok, ...rest } = result
  return rest
}
