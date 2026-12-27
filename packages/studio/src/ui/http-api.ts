// The Studio's backend over HTTP: the routes of the Studio server, same origin by default.
import {
  type ActivityState,
  EMPTY_ACTIVITY,
  parseActivityMessage,
  reduceActivity,
} from 'canvas4agents/agent'
import type {
  StudioApi,
  StudioArrangeResult,
  StudioArtboard,
  StudioExport,
  StudioFile,
  StudioKeepResult,
  StudioPlace,
  StudioProject,
  StudioSaveAsResult,
  StudioSaveResult,
  StudioShare,
  StudioSignIn,
  StudioState,
  StudioUpdate,
} from '../api.js'

export type HttpStudioOptions = {
  /** Prefix of the routes (`/api/...`), such as `http://127.0.0.1:4800`. Default: this origin. */
  base?: string
  /** Default: the global `fetch`. */
  fetch?: typeof fetch
}

/** Artboards over this size are saved without `keepalive` (browsers cap its body). */
const KEEPALIVE_LIMIT = 60_000
const ACTIVITY_TYPES = ['agent', 'status', 'draft'] as const

type WireProject = Omit<StudioProject, 'files'> & {
  files: StudioProject['files']
  [key: string]: unknown
}

const projectOf = (wire: WireProject): StudioProject => ({
  key: wire.key,
  name: wire.name,
  directory: wire.directory ?? '',
  ...(wire.place ? { place: wire.place } : {}),
  file: wire.file,
  files: wire.files ?? [],
  artboards: wire.artboards ?? [],
  ...(wire.findings ? { findings: wire.findings } : {}),
  ...(wire.share ? { share: wire.share } : {}),
  ...(typeof wire.commentsVersion === 'string' ? { commentsVersion: wire.commentsVersion } : {}),
})

/**
 * {@link StudioApi} over the Studio server's routes: `/api/state` (`?project=<key>&file=<slug>`,
 * and `&scope=project` for only that project), and per project or file key
 * `/api/canvases/<key>/…` (files, open, components, keep, restore, comments, artboards, activity,
 * stop), and per project `/api/exports/<key>` (the list, a save, `/save-as`, `/open`,
 * `/reveal`). Errors
 * carry the server's `error` text.
 */
export function httpStudioApi(options: HttpStudioOptions = {}): StudioApi {
  const base = (options.base ?? '').replace(/\/$/, '')
  const request = (url: string, init?: RequestInit) =>
    (options.fetch ?? globalThis.fetch)(`${base}${url}`, init)
  const canvas = (key: string) => `/api/canvases/${encodeURIComponent(key)}`
  const artboardPath = (file: string, id: string) =>
    `${canvas(file)}/artboards/${encodeURIComponent(id)}`

  async function send<T>(method: string, url: string, body?: unknown): Promise<T> {
    const res = await request(url, {
      method,
      ...(method === 'GET' ? {} : { headers: { 'content-type': 'application/json' } }),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (res.status === 204) return undefined as T
    const answer = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) throw new Error(answer.error ?? `${method} ${url}: ${res.status}`)
    return answer as T
  }

  return {
    async state(project, file, scope) {
      const params = new URLSearchParams()
      if (project) params.set('project', project)
      if (project && file) params.set('file', file)
      if (scope?.only) params.set('scope', 'project')
      const query = params.toString()
      const res = await request(query ? `/api/state?${query}` : '/api/state')
      if (!res.ok) throw new Error(`state: ${res.status}`)
      const wire = (await res.json()) as {
        hubPort?: number | null
        hubError?: string | null
        projects?: WireProject[]
        update?: StudioUpdate
      }
      const state: StudioState = {
        hubPort: wire.hubPort ?? null,
        hubError: wire.hubError ?? null,
        projects: (wire.projects ?? []).map(projectOf),
        ...(wire.update ? { update: wire.update } : {}),
      }
      return state
    },

    createFile: (project, input) => send<StudioFile>('POST', `${canvas(project)}/files`, input),
    renameFile: (project, fileSlug, name) =>
      send<StudioFile>('PATCH', `${canvas(project)}/files/${encodeURIComponent(fileSlug)}`, {
        name,
      }),
    deleteFile: (project, fileSlug) =>
      send<void>('DELETE', `${canvas(project)}/files/${encodeURIComponent(fileSlug)}`),
    openFile: (project, fileSlug) =>
      send<void>('PUT', `${canvas(project)}/open`, { file: fileSlug }),

    async readArtboard(file, id) {
      const res = await request(artboardPath(file, id))
      if (res.status === 404) return undefined
      if (!res.ok) throw new Error(`artboard ${id}: ${res.status}`)
      return { html: await res.text(), version: res.headers.get('x-version') ?? '' }
    },

    async saveArtboard(file, id, html, baseVersion, seen): Promise<StudioSaveResult> {
      const res = await request(artboardPath(file, id), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ html, baseVersion, seen }),
        keepalive: html.length < KEEPALIVE_LIMIT,
      })
      if (res.status === 404) return { status: 'gone' }
      const body = (await res.json().catch(() => ({}))) as {
        version?: string
        html?: string
        error?: string
      }
      if (res.status === 409) {
        return { status: 'conflict', version: body.version ?? '', html: body.html ?? '' }
      }
      if (!res.ok) throw new Error(body.error ?? `save ${id}: ${res.status}`)
      return { status: 'ok', version: body.version ?? '' }
    },

    createArtboard: (file, input) =>
      send<StudioArtboard>('POST', `${canvas(file)}/artboards`, input),
    renameArtboard: (file, id, name) =>
      send<StudioArtboard>('PATCH', artboardPath(file, id), { name }),
    syncScreen: (file, id) =>
      send<StudioArtboard>('PATCH', artboardPath(file, id), { synced: true }),
    captionArtboard: (file, id, caption) =>
      send<StudioArtboard>('PATCH', artboardPath(file, id), { caption }),
    async deleteArtboard(file, id) {
      const res = await request(artboardPath(file, id), {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
      })
      if (!res.ok && res.status !== 404) throw new Error(`delete ${id}: ${res.status}`)
    },

    keepProposal: (file, id, options) =>
      send<StudioKeepResult>('POST', `${canvas(file)}/keep`, {
        id,
        ...(options?.replaceCurrent ? { replaceCurrent: true } : {}),
      }),
    arrange: (file, moves, baseVersion) =>
      send<StudioArrangeResult>('POST', `${canvas(file)}/arrange`, { moves, baseVersion }),
    restoreProposals: (file, trash) =>
      send<{ restored: string[] }>('POST', `${canvas(file)}/restore`, { trash }),

    dismissUpdate: (version) => send<void>('POST', '/api/update/dismiss', { version }),

    async comments(file) {
      const answer = await send<{ comments?: unknown[] }>('GET', `${canvas(file)}/comments`)
      return Array.isArray(answer?.comments) ? answer.comments : []
    },
    saveComments: (file, comments) => send<void>('PUT', `${canvas(file)}/comments`, { comments }),

    async readStill(file, key) {
      const res = await request(`${canvas(file)}/stills/${key}`)
      if (!res.ok) return undefined
      const pageHeight = Number(res.headers.get('x-page-height'))
      const height = Number(res.headers.get('x-height'))
      if (!pageHeight || !height) return undefined
      const partial = res.headers.has('x-partial') ? { partial: true } : {}
      return { blob: await res.blob(), pageHeight, height, ...partial }
    },
    async saveStill(file, key, { blob, pageHeight, height, partial }) {
      const heights = `page=${pageHeight}&height=${height}${partial ? '&partial=1' : ''}`
      await request(`${canvas(file)}/stills/${key}?${heights}`, {
        method: 'PUT',
        headers: { 'content-type': blob.type },
        body: blob,
      })
    },

    share: (file, artboards) => send<StudioShare>('PUT', `${canvas(file)}/share`, { artboards }),
    stopSharing: (file) => send<void>('DELETE', `${canvas(file)}/share`),
    signInToShare: () => send<StudioSignIn>('POST', '/api/review/sign-in', {}),
    signOutOfShare: () => send<void>('POST', '/api/review/sign-out', {}),

    moveCanvas: (project, to) => send<StudioPlace>('POST', `${canvas(project)}/place`, { to }),

    components: (project) =>
      send<Awaited<ReturnType<StudioApi['components']>>>('GET', `${canvas(project)}/components`),

    activity(project, listener) {
      if (typeof EventSource !== 'function') return () => {}
      let state: ActivityState = EMPTY_ACTIVITY
      const source = new EventSource(`${base}${canvas(project)}/activity`)
      const listeners = ACTIVITY_TYPES.map((type) => {
        const onEvent = (event: Event) => {
          let data: unknown
          try {
            data = JSON.parse(String((event as MessageEvent).data))
          } catch {
            return
          }
          const message = parseActivityMessage(type, data)
          if (!message) return
          const next = reduceActivity(state, message)
          if (next === state) return
          state = next
          listener(state)
        }
        source.addEventListener(type, onEvent)
        return [type, onEvent] as const
      })
      return () => {
        for (const [type, onEvent] of listeners) source.removeEventListener(type, onEvent)
        source.close()
      }
    },

    async stop(project) {
      const answer = await send<{ stopped?: number }>('POST', `${canvas(project)}/stop`)
      return answer?.stopped ?? 0
    },

    async exports(project) {
      // A server without the route (older) lists nothing.
      const res = await request(exportsPath(project))
      if (!res.ok) return { exports: [], open: false }
      const answer = (await res.json().catch(() => ({}))) as {
        exports?: StudioExport[]
        open?: boolean
      }
      return {
        exports: Array.isArray(answer.exports) ? answer.exports : [],
        open: answer.open === true,
      }
    },
    async saveExport(project, name, blob) {
      const res = await request(`${exportsPath(project)}?name=${encodeURIComponent(name)}`, {
        method: 'POST',
        // The server refuses a body without a type, or with a type a form could send.
        headers: { 'content-type': blob.type || 'application/octet-stream' },
        body: blob,
      })
      const answer = (await res.json().catch(() => ({}))) as Partial<StudioExport> & {
        error?: string
      }
      if (!res.ok || typeof answer.path !== 'string') {
        throw new Error(answer.error ?? `save ${name}: ${res.status}`)
      }
      const saved = answer.path.slice(answer.path.lastIndexOf('/') + 1)
      return {
        name: answer.name ?? saved,
        path: answer.path,
        format: answer.format ?? saved.slice(saved.lastIndexOf('.') + 1),
        time: answer.time ?? Date.now(),
        ...(answer.size !== undefined ? { size: answer.size } : {}),
      }
    },
    async saveExportAs(project, name, blob) {
      const res = await request(
        `${exportsPath(project)}/save-as?name=${encodeURIComponent(name)}`,
        {
          method: 'POST',
          headers: { 'content-type': blob.type || 'application/octet-stream' },
          body: blob,
        },
      )
      const answer = (await res.json().catch(() => ({}))) as Partial<StudioSaveAsResult> & {
        error?: string
      }
      const statuses = ['saved', 'canceled', 'project']
      if (!res.ok || !statuses.includes(answer.status as string)) {
        throw new Error(answer.error ?? `save ${name}: ${res.status}`)
      }
      return answer as StudioSaveAsResult
    },
    openExport: (project, path) => send<void>('POST', `${exportsPath(project)}/open`, { path }),
    revealExport: (project, path) => send<void>('POST', `${exportsPath(project)}/reveal`, { path }),
  }
}

const exportsPath = (project: string) => `/api/exports/${encodeURIComponent(project)}`
