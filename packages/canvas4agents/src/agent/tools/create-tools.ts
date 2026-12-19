import { DEFAULT_MAX_INSERT_HTML } from '../../protocol.js'
import { type AgentEventInput, callLabel, createLabel, editLabel } from '../activity.js'
import { qualifyId, splitId } from '../collections.js'
import {
  addedHtml,
  DEFAULT_COMPONENTS_COLLECTION,
  type ProjectComponent,
  readComponents,
  reuseWarnings,
} from '../components.js'
import { describe } from '../describe.js'
import { type BriefSummary, briefLine } from '../design-brief.js'
import { apply, read } from '../document.js'
import type { LiveCapture, LiveComment, LiveRect } from '../live.js'
import { applyOperations, type Operation } from '../operations.js'
import type { DocumentStore } from '../store.js'
import {
  type CanvasToolName,
  type JsonSchema,
  TOOL_INPUTS,
  type ToolTextOptions,
  toolDescriptions,
} from './descriptions.js'
import type {
  LiveEditors,
  ToolArtboard,
  ToolArtboardInput,
  ToolFile,
  ToolProject,
} from './project.js'

/** A tool call: its id (to tie streamed drafts to it) and the agent session, when the host has them. */
export type ToolCall = { id?: string; session?: string }

export type ToolResult = {
  /** Text for the agent (JSON or plain lines). */
  text: string
  /** canvas_capture: the image. */
  image?: LiveCapture
  /** The call did not do what was asked (a conflict, an invalid operation). */
  isError?: boolean
}

/** One canvas tool, for any agent host: MCP, an SDK's tool list, a plugin. */
export type CanvasTool = {
  name: CanvasToolName
  title: string
  description: string
  input: JsonSchema
  /** Only reads. */
  readOnly?: boolean
  /** Its input is large and worth streaming (canvas_create): hosts should not buffer or wrap it. */
  streamsInput?: boolean
  run(input: unknown, call?: ToolCall): Promise<ToolResult>
}

/** What a tool call does, for an editor to show (an agent cursor, a status); `project` is the host's. */
export type ToolActivity = Omit<AgentEventInput, 'project'>

export type CanvasToolsOptions = ToolTextOptions & {
  /** Refuses an artboard longer than this many characters after the operations. */
  maxHtmlBytes?: number
  /** How long capture and replies wait for the editor to show a file after `openEditor`. Default 20 s. */
  openTimeoutMs?: number
}

export type CanvasToolsDeps = {
  project: ToolProject
  /** Live editors: they are the source of truth for the files they show; capture and replies need one. */
  live?: LiveEditors
  /**
   * Asks the host to open its editor on a file (after canvas_create, with the new artboards, or
   * before a capture of a file no editor shows).
   */
  openEditor?: (file: ToolFile, artboards?: readonly ToolArtboard[]) => Promise<void>
  /**
   * Where the user opens the editor on a file (such as the Studio's address). The tools give it to
   * the agent, which shares it when the user does not see the canvas yet.
   */
  editorUrl?: (file: ToolFile) => string | undefined
  /** Each call's start and end events. */
  onActivity?: (event: ToolActivity, call: ToolCall) => void
  /** canvas_create made its artboards (`call.id` ties them to the draft the editor showed) or failed. */
  onCreated?: (call: ToolCall, file: ToolFile, artboards: readonly ToolArtboard[]) => void
  onCreateFailed?: (call: ToolCall) => void
  /**
   * Lines added to a create or apply result about the HTML just written (a design check). A
   * failing check never fails the tool.
   */
  check?: (
    written: readonly { file: ToolFile; id: string; label: string; html: string }[],
  ) => Promise<string[]>
  /** Lines added to a create result (such as how to set up a design brief). */
  createNotes?: (file: ToolFile) => Promise<string[]>
  options?: CanvasToolsOptions
}

const json = (value: unknown, isError = false): ToolResult => ({
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  ...(isError ? { isError } : {}),
})

const TITLES: Record<CanvasToolName, string> = {
  canvas_create: 'Create artboards',
  canvas_list: 'List the canvas',
  canvas_read: 'Read an artboard',
  canvas_describe: 'Describe an artboard',
  canvas_apply: 'Change an artboard',
  canvas_capture: 'Capture an artboard',
  canvas_comments: 'List comments',
  canvas_reply_comment: 'Reply to a comment',
  canvas_components: 'List the project components',
  canvas_design_context: 'Read the design brief',
}

/** Validates the create input beyond its schema, so a bad call explains itself. */
export function parseCreateInput(input: unknown): {
  file?: string
  group?: string
  artboards: ToolArtboardInput[]
} {
  const { group, artboards, file } = (input ?? {}) as {
    group?: unknown
    artboards?: unknown
    file?: unknown
  }
  if (!Array.isArray(artboards) || artboards.length < 1 || artboards.length > 4) {
    throw new Error('Pass 1 to 4 artboards.')
  }
  const parsed = artboards.map((item, index) => {
    const { name, html, width } = (item ?? {}) as {
      name?: unknown
      html?: unknown
      width?: unknown
    }
    if (typeof html !== 'string' || !html.trim())
      throw new Error(`Artboard ${index + 1} has no html.`)
    const valid =
      typeof width === 'number' && Number.isInteger(width) && width >= 240 && width <= 3840
    return {
      name: typeof name === 'string' && name.trim() ? name.trim() : `Artboard ${index + 1}`,
      html,
      ...(valid ? { width } : {}),
    }
  })
  const name = typeof group === 'string' && group.trim() ? group.trim() : undefined
  if (parsed.length > 1 && !name) throw new Error('Variations need a `group` name.')
  const fileName = typeof file === 'string' && file.trim() ? file.trim().slice(0, 200) : undefined
  return {
    ...(fileName ? { file: fileName } : {}),
    ...(name ? { group: name } : {}),
    artboards: parsed,
  }
}

const labelOf = (artboard: Pick<ToolArtboard, 'name' | 'group'>) =>
  artboard.group ? `${artboard.group} · ${artboard.name}` : artboard.name

/**
 * The canvas tools over a project of canvas files and, optionally, live editors: create, list,
 * read, describe, apply (with the version check), capture, comments and components. Register
 * them in any agent host; `@canvas4agents/mcp` serves them over MCP.
 *
 * ```ts
 * const tools = createCanvasTools({ project: storeProject(createMemoryStore(docs)) })
 * const result = await tools.find((tool) => tool.name === 'canvas_list')!.run({})
 * ```
 */
export function createCanvasTools(deps: CanvasToolsDeps): CanvasTool[] {
  const { project, live } = deps
  const options = deps.options ?? {}
  const texts = toolDescriptions({
    ...options,
    designBrief: options.designBrief ?? Boolean(project.designContext),
  })
  const componentsFile = options.componentsFile ?? DEFAULT_COMPONENTS_COLLECTION
  const insertLimit = options.insertLimit ?? DEFAULT_MAX_INSERT_HTML
  const openTimeoutMs = options.openTimeoutMs ?? 20_000
  const editorName = options.editorName ?? 'the editor'

  const qualified = (file: ToolFile, id: string) =>
    file.qualified === false ? id : qualifyId(file.slug, id)
  const liveRef = (file: ToolFile): string | undefined =>
    file.liveCollection === null ? undefined : (file.liveCollection ?? file.slug)

  /** The live editor's documents of this file, when an editor shows it. */
  const liveStore = async (file: ToolFile): Promise<DocumentStore | undefined> => {
    if (!live?.connected) return undefined
    if (file.liveOnly) return file.store
    const ref = liveRef(file)
    if (ref === undefined) return undefined
    const scoped = (await live.collections()).some((entry) => entry.slug === ref)
      ? await live.collection(ref)
      : undefined
    return scoped && (await scoped.list()).length ? scoped : undefined
  }

  /** The live editor when it shows this file (a write also goes to the file), else the file. */
  const source = async (file: ToolFile): Promise<DocumentStore> => {
    const scoped = await liveStore(file)
    if (!scoped || file.liveOnly) return file.store
    return {
      list: () => scoped.list(),
      get: (id) => scoped.get(id),
      put: async (id, html, putOptions) => {
        const result = await scoped.put(id, html, putOptions)
        if (result.ok) await file.save?.(id, html)
        return result
      },
    }
  }

  const fileList = async () =>
    (await project.files()).map((file) => `${file.name} (${file.slug})`).join(', ')

  /** The file a live editor shows, else the project's default. */
  const defaultFile = async (): Promise<ToolFile> => {
    if (live?.connected && live.shown) {
      for (const file of await project.files()) {
        if (liveRef(file) === live.shown || (file.liveOnly && file.slug === live.shown)) return file
      }
    }
    return project.defaultFile()
  }

  const fileFor = async (ref: string | undefined, create = false): Promise<ToolFile> => {
    if (!ref?.trim()) return defaultFile()
    const found = await project.file(ref)
    if (found) return found
    if (create && project.createFile) return project.createFile(ref)
    throw new Error(`No canvas file "${ref}". The files are: ${await fileList()}.`)
  }

  const has = async (file: ToolFile, id: string) =>
    (await file.artboards()).some((artboard) => artboard.id === id) ||
    Boolean(await (await source(file)).get(id))

  /** The file and id of an artboard: by `file`, a qualified id, or the one file that has it. */
  const target = async (input: { id: string; file?: string }) => {
    const files = await project.files()
    // A plain id may contain ":" in a project whose ids are not qualified.
    const flat = files.length === 1 && files[0]?.qualified === false
    const parts: { collection?: string; id: string } = flat ? { id: input.id } : splitId(input.id)
    const ref = input.file ?? parts.collection
    if (ref) return { file: await fileFor(ref), id: parts.id }
    const file = await defaultFile()
    if (await has(file, parts.id)) return { file, id: parts.id }
    const owners: ToolFile[] = []
    for (const other of files) if (await has(other, parts.id)) owners.push(other)
    return { file: owners.length === 1 && owners[0] ? owners[0] : file, id: parts.id }
  }

  const nameOf = async (file: ToolFile, id: string) => {
    const artboard = (await file.artboards()).find((entry) => entry.id === id)
    return artboard ? labelOf(artboard) : id
  }

  const components = async (): Promise<{ file?: ToolFile; list: ProjectComponent[] }> => {
    const file = await project.file(componentsFile)
    if (!file) return { list: [] }
    return { file, list: await readComponents(await source(file)) }
  }

  const reuse = async (file: ToolFile, html: string) => {
    const library = await components()
    if (!library.file || library.file.slug === file.slug) return []
    return reuseWarnings(html, library.list, { collection: componentsFile })
  }

  const check = async (file: ToolFile, written: readonly { id: string; html: string }[]) => {
    if (!deps.check) return []
    try {
      return await deps.check(
        written.map((entry) => ({ file, ...entry, label: qualified(file, entry.id) })),
      )
    } catch {
      return []
    }
  }

  /** ` at <url>` when the host gives the editor's address and no live editor shows `file`. */
  const editorLink = (file: ToolFile): string => {
    const url = deps.editorUrl?.(file)
    if (!url || (live?.connected && live.shown === file.slug)) return ''
    return ` at ${url} (share this link with the user if they have not opened it)`
  }

  /** The live editors once one shows this file, opening the editor on it when it can. */
  const liveOn = async (file: ToolFile): Promise<LiveEditors> => {
    if (!live) throw new Error(`This needs ${editorName} open with its live session.`)
    if (await liveStore(file)) return live
    if (deps.openEditor) {
      await project.setOpen?.(file.slug)
      await deps.openEditor(file)
      const until = Date.now() + openTimeoutMs
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 250))
        if (await liveStore(file)) return live
      }
    }
    const url = deps.editorUrl?.(file)
    throw new Error(
      live.connected
        ? `${capitalize(editorName)} does not show the file "${file.name}". Ask the user to open it${url ? ` (${url})` : ''} and try again.`
        : `${capitalize(editorName)} is not connected. Ask the user to open it${url ? ` (${url})` : ' with its live session on'} and try again.`,
    )
  }

  /** Runs a call between its start and end activity events. */
  async function track<T>(
    call: ToolCall,
    file: ToolFile | undefined,
    event: Omit<ToolActivity, 'phase' | 'ok' | 'file'>,
    run: () => Promise<T>,
    end?: (result: T) => { ok: boolean; event?: Partial<ToolActivity> },
  ): Promise<T> {
    const notify = deps.onActivity
    const where = file ? { file: file.slug } : {}
    notify?.({ ...event, ...where, phase: 'start' }, call)
    let ok = false
    let after: Partial<ToolActivity> = {}
    try {
      const result = await run()
      const outcome = end?.(result) ?? { ok: true }
      ok = outcome.ok
      after = outcome.event ?? {}
      return result
    } finally {
      notify?.({ ...event, ...after, ...where, phase: 'end', ok }, call)
    }
  }

  /** A file's comments: the live editor's when it shows the file, else the saved ones. */
  const commentsOf = async (file: ToolFile): Promise<LiveComment[]> => {
    if (live?.capabilities.comments && (await liveStore(file))) {
      const ref = file.liveOnly ? (file.qualified === false ? undefined : file.slug) : liveRef(file)
      return live.comments().flatMap((comment) => {
        if (ref === undefined) return comment.documentId.includes(':') ? [] : [comment]
        const parts = splitId(comment.documentId)
        return parts.collection === ref ? [{ ...comment, documentId: parts.id }] : []
      })
    }
    return (await file.comments?.()) ?? []
  }

  const tools: CanvasTool[] = []
  const add = (
    name: CanvasToolName,
    run: CanvasTool['run'],
    extra: Pick<CanvasTool, 'readOnly' | 'streamsInput'> = {},
  ) =>
    tools.push({
      name,
      title: TITLES[name],
      description: texts[name],
      input: TOOL_INPUTS[name],
      run,
      ...extra,
    })

  if (project.canCreate !== false)
    add(
      'canvas_create',
      async (input, call = {}) => {
        let parsed: ReturnType<typeof parseCreateInput>
        let file: ToolFile
        try {
          parsed = parseCreateInput(input)
          file = await fileFor(parsed.file, true)
          if (!file.create)
            throw new Error(`The file "${file.name}" cannot get new artboards here.`)
        } catch (error) {
          deps.onCreateFailed?.(call)
          throw error
        }
        const { group, artboards } = parsed
        const create = file.create.bind(file)
        const created = await track(
          call,
          file,
          {
            action: 'create',
            label: createLabel(
              group,
              artboards.map((artboard) => artboard.name),
            ),
          },
          async () => {
            try {
              const made = await create(artboards, group)
              // Before the end events, so an editor swaps its placeholders in place.
              deps.onCreated?.(call, file, made)
              return made
            } catch (error) {
              deps.onCreateFailed?.(call)
              throw error
            }
          },
          ([first]) => ({
            ok: true,
            event: first ? { artboard: first.id, label: `Creating ${labelOf(first)}` } : {},
          }),
        )
        // One more end event per further variation: an editor places each at its cursor.
        for (const artboard of created.slice(1)) {
          deps.onActivity?.(
            {
              file: file.slug,
              action: 'create',
              artboard: artboard.id,
              label: `Creating ${labelOf(artboard)}`,
              phase: 'end',
              ok: true,
            },
            call,
          )
        }
        await project.setOpen?.(file.slug)
        await deps.openEditor?.(file, created)
        const warnings = await reuse(file, artboards.map((artboard) => artboard.html).join('\n'))
        const checked = await check(
          file,
          created.map((artboard, index) => ({
            id: artboard.id,
            html: artboards[index]?.html ?? '',
          })),
        )
        const brief = await project.designContext?.().catch(() => undefined)
        const notes = [
          ...(brief && !brief.design
            ? [briefLine(brief, options.briefSetup ? { setup: options.briefSetup } : {})]
            : []),
          ...((await deps.createNotes?.(file)) ?? []),
        ]
        return json(
          [
            `Created ${created.length} artboard${created.length === 1 ? '' : 's'} in the canvas file "${file.name}"${file.location ? ` (files in ${file.location})` : ''}:`,
            ...created.map((artboard) => `- ${qualified(file, artboard.id)}: ${labelOf(artboard)}`),
            ...(warnings.length
              ? ['', 'Project components not reused:', ...warnings.map((line) => `- ${line}`)]
              : []),
            ...(checked.length ? ['', ...checked] : []),
            ...(notes.length ? ['', ...notes] : []),
            '',
            `The user sees them in ${editorName}${editorLink(file)}. Wait for their feedback; change an artboard with canvas_describe and canvas_apply.`,
          ].join('\n'),
        )
      },
      { streamsInput: true },
    )

  add(
    'canvas_list',
    async (input, call = {}) => {
      const { file: ref } = (input ?? {}) as { file?: string }
      return track(call, undefined, callLabel('list'), async () => {
        const files = ref ? [await fileFor(ref)] : await project.files()
        const fallback = await defaultFile()
        const listed = []
        let shown: ToolFile | undefined
        for (const file of files) {
          const store = await source(file)
          if (!shown && live?.connected && (await liveStore(file))) shown = file
          const documents = new Map((await store.list()).map((document) => [document.id, document]))
          const order = await file.artboards()
          const known = new Set(order.map((artboard) => artboard.id))
          const extra = [...documents.values()]
            .filter((document) => !known.has(document.id))
            .map((document) => ({ id: document.id, name: document.name ?? document.id }))
          const artboards = [...order, ...extra].flatMap((artboard) => {
            const document = documents.get(artboard.id)
            if (!document) return []
            return [
              {
                id: qualified(file, artboard.id),
                name: artboard.name,
                ...('group' in artboard && artboard.group ? { group: artboard.group } : {}),
                version: document.version,
                editedBy: document.editedBy,
                bytes: document.bytes,
              },
            ]
          })
          listed.push({ file: file.slug, name: file.name, artboards })
        }
        const url = deps.editorUrl?.(shown ?? fallback)
        return json({
          ...(live ? { editor: shown ? `open on the file "${shown.name}"` : 'closed' } : {}),
          ...(url ? { editorUrl: url } : {}),
          defaultFile: fallback.slug,
          files: listed,
        })
      })
    },
    { readOnly: true },
  )

  add(
    'canvas_read',
    async (input, call = {}) => {
      const { file, id } = await target(input as { id: string; file?: string })
      return track(
        call,
        file,
        { ...callLabel('read', await nameOf(file, id)), artboard: id },
        async () => {
          const result = await read(await source(file), id)
          if (!result.ok) throw new Error(`${result.message} (file "${file.name}")`)
          const { ok: _ok, ...rest } = result
          return json({ ...rest, id: qualified(file, id), file: file.name })
        },
      )
    },
    { readOnly: true },
  )

  add(
    'canvas_describe',
    async (input, call = {}) => {
      const { root, maxNodes, maxDepth } = input as {
        root?: string
        maxNodes?: number
        maxDepth?: number
      }
      const { file, id } = await target(input as { id: string; file?: string })
      const event = {
        ...callLabel('describe', await nameOf(file, id)),
        artboard: id,
        ...(root ? { target: { nodeId: root } } : {}),
      }
      return track(call, file, event, async () => {
        const document = await (await source(file)).get(id)
        if (!document) {
          throw new Error(
            `No artboard "${id}" in the file "${file.name}". List them with canvas_list.`,
          )
        }
        const outline = describe(document.html, {
          ...(root ? { root } : {}),
          ...(maxNodes ? { maxNodes } : {}),
          ...(maxDepth !== undefined ? { maxDepth } : {}),
        })
        const header = [
          `id: ${qualified(file, id)}`,
          `version: ${document.version}`,
          `editedBy: ${document.editedBy}`,
          `elements: ${outline.count}${outline.truncated ? ' (truncated)' : ''}`,
        ].join('\n')
        return json(`${header}\n\n${outline.text}`)
      })
    },
    { readOnly: true },
  )

  add('canvas_apply', async (input, call = {}) => {
    const { baseVersion, operations } = input as { baseVersion: string; operations: Operation[] }
    const { file, id } = await target(input as { id: string; file?: string })
    const store = await source(file)
    // A dry run on the current HTML names the element the cursor goes to before the write.
    const current = await store.get(id)
    const dry = current ? applyOperations(current.html, operations) : undefined
    const applied = dry?.ok ? dry.applied : undefined
    const event = {
      action: 'edit' as const,
      artboard: id,
      label: editLabel(operations, applied, await nameOf(file, id)),
      ...(applied?.[0]?.nodeId ? { target: { nodeId: applied[0].nodeId } } : {}),
    }
    const result = await track(
      call,
      file,
      event,
      () =>
        apply(store, id, operations, {
          baseVersion,
          ...(options.maxHtmlBytes ? { maxHtmlBytes: options.maxHtmlBytes } : {}),
        }),
      (outcome) => ({ ok: outcome.status === 'ok' }),
    )
    const warnings = result.status === 'ok' ? await reuse(file, addedHtml(operations)) : []
    const written = result.status === 'ok' ? await store.get(id) : undefined
    const checked = written ? await check(file, [{ id, html: written.html }]) : []
    return json(
      {
        ...result,
        ...(warnings.length ? { warnings } : {}),
        ...(checked.length ? { designCheck: checked } : {}),
      },
      result.status !== 'ok',
    )
  })

  if (live) {
    add(
      'canvas_capture',
      async (input, call = {}) => {
        const { rect, width } = input as { rect?: LiveRect; width?: number }
        const { file, id } = await target(input as { id: string; file?: string })
        if (!(await has(file, id))) {
          throw new Error(
            `No artboard "${id}" in the file "${file.name}". List them with canvas_list.`,
          )
        }
        return track(
          call,
          file,
          { ...callLabel('capture', await nameOf(file, id)), artboard: id },
          async () => {
            const editors = await liveOn(file)
            if (!editors.capabilities.capture) {
              throw new Error(`${capitalize(editorName)} cannot capture images.`)
            }
            const ref = file.liveOnly
              ? file.qualified === false
                ? id
                : qualifyId(file.slug, id)
              : qualifyId(liveRef(file), id)
            const image = await editors.capture(ref, {
              ...(rect ? { rect } : {}),
              ...(width ? { width } : {}),
            })
            return {
              text: `${qualified(file, id)}: ${image.width}x${image.height} px`,
              image,
            }
          },
        )
      },
      { readOnly: true },
    )
  }

  add(
    'canvas_comments',
    async (input, call = {}) => {
      const {
        artboard,
        includeResolved,
        file: ref,
      } = (input ?? {}) as {
        artboard?: string
        file?: string
        includeResolved?: boolean
      }
      const files = await project.files()
      const flat = files.length === 1 && files[0]?.qualified === false
      const parts: { collection?: string; id: string } | undefined = artboard
        ? flat
          ? { id: artboard }
          : splitId(artboard)
        : undefined
      const named = ref ?? parts?.collection
      const one = named ? await fileFor(named) : undefined
      const event =
        one && parts
          ? { ...callLabel('comments', await nameOf(one, parts.id)), artboard: parts.id }
          : callLabel('comments')
      return track(call, one, event, async () => {
        const comments = []
        for (const file of one ? [one] : files) {
          for (const { documentId, collection: _collection, ...comment } of await commentsOf(
            file,
          )) {
            if (parts && documentId !== parts.id) continue
            if (!includeResolved && comment.resolved) continue
            comments.push({ artboard: qualified(file, documentId), ...comment })
          }
        }
        return json({ comments })
      })
    },
    { readOnly: true },
  )

  if (live) {
    add('canvas_reply_comment', async (input, call = {}) => {
      const {
        commentId,
        body,
        file: ref,
      } = input as {
        commentId: string
        body: string
        file?: string
      }
      let file = ref ? await fileFor(ref) : undefined
      if (!file) {
        for (const candidate of await project.files()) {
          if ((await commentsOf(candidate)).some((comment) => comment.id === commentId)) {
            file = candidate
          }
        }
      }
      file ??= await defaultFile()
      const editors = await liveOn(file)
      if (!editors.capabilities.comments) {
        throw new Error(`${capitalize(editorName)} does not share comments.`)
      }
      // The cursor goes to the commented element.
      const comment = (await commentsOf(file)).find((entry) => entry.id === commentId)
      const event = {
        ...callLabel('reply'),
        ...(comment ? { artboard: comment.documentId } : {}),
        ...(comment?.nodeId ? { target: { nodeId: comment.nodeId } } : {}),
      }
      return track(call, file, event, async () => {
        if (!(await editors.replyComment(commentId, body))) {
          throw new Error(`No comment "${commentId}".`)
        }
        return json('Replied.')
      })
    })
  }

  add(
    'canvas_components',
    async (_input, call = {}) =>
      track(call, undefined, callLabel('components'), async () => {
        const { file, list } = await components()
        if (!file || !list.length) {
          return json(
            file
              ? `The canvas file "${file.name}" has no marked components yet: mark each one with data-component="<Name>" (uppercase first letter) and data-variant.`
              : `This project has no "${componentsFile}" canvas file yet. Build it from the code: canvas_create with file "${componentsFile}" (see this tool's description).`,
          )
        }
        return json({
          file: file.name,
          components: list.map((component) => ({
            name: component.name,
            variants: component.variants.map((variant) => ({
              variant: variant.variant,
              artboard: qualified(file, variant.artboard),
              bytes: variant.html.length,
              ...(variant.html.length > insertLimit
                ? {
                    note: `Over the editor's ${insertLimit}-character insert limit: the user cannot insert it from the Insert panel.`,
                  }
                : {}),
              html: variant.html,
            })),
          })),
        })
      }),
    { readOnly: true },
  )

  const designContext = project.designContext?.bind(project)
  if (designContext) {
    add(
      'canvas_design_context',
      async (_input, call = {}) =>
        track(call, undefined, callLabel('context'), async () => {
          const { design, product, extra } = await designContext()
          const view = (brief: BriefSummary | undefined) =>
            brief
              ? {
                  path: brief.path,
                  sections: brief.sections,
                  summary: brief.summary,
                  ...(brief.truncated ? { truncated: true } : {}),
                }
              : null
          return json({
            design: view(design),
            product: view(product),
            guidance: briefLine(
              { ...(design ? { design } : {}), ...(product ? { product } : {}) },
              options.briefSetup ? { setup: options.briefSetup } : {},
            ),
            ...extra,
          })
        }),
      { readOnly: true },
    )
  }

  return tools
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
