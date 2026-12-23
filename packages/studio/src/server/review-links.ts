/// <reference types="node" />
import { randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { type CanvasFile, LockedError, withLock } from '@canvas4agents/workspace'
import type { CanvasComment, CanvasCommentReply } from 'canvas4agents/react'
import type { StudioShare, StudioSignIn } from '../api.js'
import { mergeReviewComment, REVIEW_PREFIX } from '../review-comments.js'

export type ReviewLinksOptions = {
  /** The review service, such as `https://app.canvas4agents.dev`: https, or http on this machine. */
  url: string
  /** Where the account and the links are kept. Default {@link reviewLinksFile}. */
  file?: string
  fetch?: typeof fetch
  /** At most one sync of a file's comments in this many ms. Default 5000. */
  interval?: number
}

/** Why the service refused, or could not be reached: a short message for the person. */
export class ReviewError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

/** Review links: sharing a canvas file by link and bringing its comments back. */
export type ReviewLinks = {
  /** What is known of a file's link, without waiting for the service. Starts a sync when due. */
  status(file: CanvasFile): Promise<StudioShare>
  /** Asks for a code to approve in the browser; {@link status} has the account once approved. */
  signIn(): Promise<StudioSignIn>
  signOut(): Promise<void>
  /** Makes the file's link, or updates it, with these artboards as they are now. */
  share(file: CanvasFile, artboards: readonly string[]): Promise<void>
  /** Brings the last comments, then deletes the link and all it had on the service. */
  stop(file: CanvasFile): Promise<void>
  /** Sends the replies and resolves of this machine and brings the comments of the link. */
  sync(file: CanvasFile): Promise<void>
}

type Link = {
  slug: string
  url: string
  updatedAt: number
  artboards: { id: string; version: string }[]
}
/** `links` by the folder of the canvas file. */
type Saved = { token?: string; name?: string; links: Record<string, Link> }

type RemoteMessage = {
  id: string
  authorName: string
  authorAvatar: string | null
  body: string
  createdAt: string
}
type RemoteComment = RemoteMessage & {
  artboardId: string
  path: string
  target: CanvasComment['target']
  resolvedAt: string | null
  replies: RemoteMessage[]
}

const CLIENT = 'canvas4agents-studio'
const TIMEOUT_MS = 30_000
const SIGNED_OUT = 'Sign in again to update the link and its comments.'

/**
 * The account and the links of this person: outside the projects, since a link opens the designs
 * to whoever has it and a project may be public.
 */
export function reviewLinksFile(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return path.join(
    env.XDG_CONFIG_HOME || path.join(home, '.config'),
    'canvas4agents',
    'review-links.json',
  )
}

const toReply = (reply: RemoteMessage, sentFrom?: string): CanvasCommentReply => ({
  id: REVIEW_PREFIX + reply.id,
  author: 'user',
  authorName: reply.authorName,
  authorAvatarUrl: reply.authorAvatar,
  body: reply.body,
  createdAt: reply.createdAt,
  ...(sentFrom ? { sentFrom } : {}),
})

/** The service's comment over the one kept here, if any. */
function toComment(remote: RemoteComment, local: CanvasComment | undefined): CanvasComment {
  const sent = new Map(local?.replies?.map((reply) => [reply.id, reply.sentFrom]))
  const comment: CanvasComment = {
    id: REVIEW_PREFIX + remote.id,
    artboardId: remote.artboardId,
    path: remote.path,
    target: remote.target,
    body: remote.body,
    authorName: remote.authorName,
    authorAvatarUrl: remote.authorAvatar,
    createdAt: remote.createdAt,
    resolvedAt: remote.resolvedAt,
    review: { resolved: Boolean(remote.resolvedAt) },
    access: { edit: false, remove: false },
    replies: remote.replies.map((reply) => toReply(reply, sent.get(REVIEW_PREFIX + reply.id))),
  }
  return local ? mergeReviewComment(local, comment) : comment
}

export function createReviewLinks(options: ReviewLinksOptions): ReviewLinks {
  const base = new URL(options.url)
  const local = ['localhost', '127.0.0.1'].includes(base.hostname)
  if (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) {
    throw new Error(`The review service must be on https: ${options.url}`)
  }
  const store = options.file ?? reviewLinksFile()
  const interval = options.interval ?? 5000
  let pending: (StudioSignIn & { until: number }) | undefined
  let signInError: string | undefined
  /** Per file: when it was last synced, the sync running and why the last one failed. */
  const syncs = new Map<string, { at: number; running?: Promise<void>; error?: string }>()

  async function read(): Promise<Saved> {
    let text: string
    try {
      text = await readFile(store, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { links: {} }
      throw error
    }
    const saved = JSON.parse(text) as Partial<Saved> & { server?: string }
    // An account of another service (a test one) is not for this one.
    return saved.server === base.origin ? { ...saved, links: saved.links ?? {} } : { links: {} }
  }
  /** {@link read}, with the file's link brought along when its canvas moved to another folder. */
  async function readFor(file: CanvasFile): Promise<Saved> {
    const saved = await read()
    if (saved.links[file.root]) return saved
    const before = file.formerRoots.find((root) => saved.links[root])
    if (!before) return saved
    await change((current) => {
      const link = current.links[before]
      if (!link || current.links[file.root]) return
      current.links[file.root] = link
      delete current.links[before]
    })
    return read()
  }
  /** One change at a time, readable by this person only: it has the account's token. */
  function change(apply: (saved: Saved) => void): Promise<void> {
    return withLock(store, async () => {
      const saved = await read()
      apply(saved)
      await mkdir(path.dirname(store), { recursive: true })
      const temporary = `${store}.${randomBytes(6).toString('hex')}.tmp`
      try {
        await writeFile(
          temporary,
          `${JSON.stringify({ server: base.origin, ...saved }, null, 2)}\n`,
          { mode: 0o600 },
        )
        await chmod(temporary, 0o600)
        await rename(temporary, store)
      } catch (error) {
        await rm(temporary, { force: true })
        throw error
      }
    })
  }

  async function call<T>(route: string, method = 'GET', body?: unknown, token?: string) {
    let response: Response
    try {
      response = await (options.fetch ?? fetch)(new URL(route, base), {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new ReviewError('offline', 'There is no connection to the review service.')
    }
    if (response.status === 204) return undefined as T
    const answer = (await response.json().catch(() => ({}))) as {
      error?: string
      message?: string
    }
    if (!response.ok) {
      const code = answer.error ?? 'server'
      if (response.status === 401 && token) {
        await change((saved) => {
          if (saved.token === token) delete saved.token
        })
        throw new ReviewError('sign_in', SIGNED_OUT)
      }
      throw new ReviewError(code, answer.message ?? 'The review service did not answer. Try again.')
    }
    return answer as T
  }

  async function account(file: CanvasFile): Promise<{ saved: Saved; token: string }> {
    const saved = await readFor(file)
    if (!saved.token) throw new ReviewError('sign_in', 'Sign in to share.')
    return { saved, token: saved.token }
  }
  const linkPath = (link: Link) => `/api/links/${encodeURIComponent(link.slug)}`
  const editComments = (
    file: CanvasFile,
    edit: (comments: CanvasComment[]) => readonly CanvasComment[],
  ) => file.updateComments((saved) => edit(saved as CanvasComment[]))

  /** The link is gone: what people wrote stays in the canvas, as comments of its own. */
  async function forget(file: CanvasFile) {
    await change((saved) => {
      delete saved.links[file.root]
    })
    syncs.delete(file.root)
    await editComments(file, (comments) =>
      comments.map((comment) => {
        if (!comment?.review) return comment
        const { review: _review, access: _access, ...rest } = comment
        return { ...rest, fromReviewLink: true }
      }),
    )
  }

  /** Waits for the approval in the browser, without keeping the process alive. */
  async function waitForApproval(device: string, seconds: number, mine: StudioSignIn) {
    while (pending === mine && Date.now() < (pending?.until ?? 0)) {
      await new Promise((done) => setTimeout(done, seconds * 1000).unref())
      if (pending !== mine) return
      try {
        const { access_token: token } = await call<{ access_token: string }>(
          '/api/auth/device/token',
          'POST',
          {
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            device_code: device,
            client_id: CLIENT,
          },
        )
        const { user } = await call<{ user: { name: string } | null }>(
          '/api/me',
          'GET',
          undefined,
          token,
        )
        await change((saved) => {
          saved.token = token
          saved.name = user?.name ?? ''
        })
        syncs.clear()
        break
      } catch (error) {
        const code = error instanceof ReviewError ? error.code : ''
        if (code === 'slow_down') seconds += 5
        else if (code !== 'authorization_pending' && code !== 'offline') {
          signInError =
            code === 'access_denied'
              ? 'The sign-in was denied in the browser.'
              : 'The sign-in expired. Try again.'
          break
        }
      }
    }
    if (pending === mine) pending = undefined
  }

  /** One sync of a link at a time, in any process: two would send the same reply twice. */
  async function runSync(file: CanvasFile, wait?: number) {
    const { saved, token } = await account(file)
    const link = saved.links[file.root]
    if (!link) return
    await withLock(
      `${store}.${link.slug}`,
      () => syncLink(file, link, token),
      wait === undefined ? {} : { wait },
    )
  }

  async function syncLink(file: CanvasFile, link: Link, token: string) {
    const comments = `${linkPath(link)}/comments`
    try {
      for (const comment of (await file.comments()) as CanvasComment[]) {
        if (!comment?.review) continue
        const remoteId = comment.id.slice(REVIEW_PREFIX.length)
        const resolved = Boolean(comment.resolvedAt)
        try {
          if (resolved !== comment.review.resolved) {
            await call(`${comments}/${remoteId}`, 'PATCH', { resolved }, token)
          }
          for (const reply of comment.replies ?? []) {
            // The agent's replies stay on this machine: only the person speaks to the reviewers.
            if (reply.author !== 'user' || reply.id.startsWith(REVIEW_PREFIX)) continue
            const input = { parentId: remoteId, body: reply.body }
            const sent = await call<RemoteMessage>(comments, 'POST', input, token)
            // Marked at once, so a failure further on never sends it twice.
            await editComments(file, (current) =>
              current.map((entry) =>
                entry?.id === comment.id
                  ? {
                      ...entry,
                      replies: (entry.replies ?? []).map((item) =>
                        item.id === reply.id ? toReply(sent, reply.id) : item,
                      ),
                    }
                  : entry,
              ),
            )
          }
        } catch (error) {
          // Deleted on the review page meanwhile: the list below drops it.
          if (!(error instanceof ReviewError && error.code === 'comment_gone')) throw error
        }
      }
      const answer = await call<{ comments?: RemoteComment[] }>(comments, 'GET', undefined, token)
      const { comments: list } = answer
      // Anything but a list is a failure, not "no comments": nothing is dropped for it.
      if (!Array.isArray(list)) throw new ReviewError('server', 'The review service failed.')
      await editComments(file, (current) => {
        const byId = new Map(current.map((comment) => [comment?.id, comment]))
        const merged = new Map(
          list.map((remote) => {
            const id = REVIEW_PREFIX + remote.id
            return [id, toComment(remote, byId.get(id))]
          }),
        )
        const kept = current.flatMap((comment) => {
          if (!comment?.review) return [comment]
          const next = merged.get(comment.id)
          merged.delete(comment.id)
          return next ? [next] : []
        })
        return [...kept, ...merged.values()]
      })
    } catch (error) {
      if (error instanceof ReviewError && error.code === 'link_gone') await forget(file)
      throw error
    }
  }

  function sync(file: CanvasFile, wait?: number): Promise<void> {
    const state = syncs.get(file.root) ?? { at: 0 }
    syncs.set(file.root, state)
    state.running ??= runSync(file, wait)
      .then(() => {
        delete state.error
      })
      .catch((error: unknown) => {
        // Another process is at it: its comments come through the canvas.
        if (wait === 0 && error instanceof LockedError) return
        state.error = error instanceof ReviewError ? error.message : 'Could not sync the comments.'
        throw error
      })
      .finally(() => {
        state.at = Date.now()
        delete state.running
      })
    return state.running
  }

  return {
    sync: (file) => sync(file),

    async status(file) {
      // The Studio reads this with all the rest: a damaged file must not keep it from opening.
      const saved = await readFor(file).catch(() => undefined)
      if (!saved) return { error: `Could not read your review links in ${store}.` }
      const link = saved.links[file.root]
      if (link && saved.token && Date.now() - (syncs.get(file.root)?.at ?? 0) >= interval) {
        sync(file, 0).catch(() => {})
      }
      const now = link ? new Map((await file.state()).map((item) => [item.id, item.version])) : null
      const error = signInError ?? (link && !saved.token ? SIGNED_OUT : syncs.get(file.root)?.error)
      return {
        ...(saved.token ? { account: saved.name || 'Your account' } : {}),
        ...(pending ? { signIn: { code: pending.code, url: pending.url } } : {}),
        ...(link && now
          ? {
              link: {
                url: link.url,
                updatedAt: link.updatedAt,
                artboards: link.artboards.map((item) => item.id),
                changed: link.artboards
                  .filter((item) => now.get(item.id) !== item.version)
                  .map((item) => item.id),
              },
            }
          : {}),
        ...(error ? { error } : {}),
      }
    },

    async signIn() {
      signInError = undefined
      const answer = await call<{
        device_code: string
        user_code: string
        verification_uri_complete: string
        expires_in: number
        interval: number
      }>('/api/auth/device/code', 'POST', { client_id: CLIENT })
      // The person's browser goes there: never to another site, whatever the answer says.
      if (new URL(answer.verification_uri_complete).origin !== base.origin) {
        throw new ReviewError('server', 'The review service gave a wrong address.')
      }
      const mine = {
        code: answer.user_code,
        url: answer.verification_uri_complete,
        until: Date.now() + answer.expires_in * 1000,
      }
      pending = mine
      void waitForApproval(answer.device_code, answer.interval, mine)
      return { code: mine.code, url: mine.url }
    },

    async signOut() {
      pending = undefined
      signInError = undefined
      const { token } = await read()
      await change((saved) => {
        delete saved.token
        delete saved.name
      })
      if (token) await call('/api/auth/sign-out', 'POST', {}, token).catch(() => {})
    },

    async share(file, ids) {
      const { saved, token } = await account(file)
      await file.sync(0)
      const wanted = new Set(ids)
      const listed = file.list().filter((artboard) => wanted.has(artboard.id))
      const artboards = []
      const versions: Link['artboards'] = []
      for (const { id, name, group, width, row, column } of listed) {
        const document = await file.read(id)
        if (!document) continue
        versions.push({ id, version: document.version })
        artboards.push({ id, name, group, width, row, column, html: document.html })
      }
      if (!artboards.length) throw new ReviewError('invalid', 'Choose at least one artboard.')
      const link = saved.links[file.root]
      const body = { title: file.fileName, artboards }
      let answer: { slug: string; url: string; updatedAt: number }
      try {
        answer = await call(
          link ? linkPath(link) : '/api/links',
          link ? 'PUT' : 'POST',
          body,
          token,
        )
      } catch (error) {
        if (link && error instanceof ReviewError && error.code === 'link_gone') await forget(file)
        throw error
      }
      await change((current) => {
        current.links[file.root] = {
          slug: answer.slug,
          url: answer.url,
          updatedAt: answer.updatedAt,
          artboards: versions,
        }
      })
    },

    async stop(file) {
      const { saved, token } = await account(file)
      const link = saved.links[file.root]
      if (!link) return
      try {
        // The service deletes the comments with the link: without them here, nothing is deleted.
        await syncs.get(file.root)?.running?.catch(() => {})
        await sync(file)
        await call(linkPath(link), 'DELETE', undefined, token)
      } catch (error) {
        if (!(error instanceof ReviewError && error.code === 'link_gone')) throw error
      }
      await forget(file)
    },
  }
}
