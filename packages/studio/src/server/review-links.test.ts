// @vitest-environment node
/// <reference types="node" />
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type CanvasFile, Workspace } from '@canvas4agents/workspace'
import type { CanvasComment } from 'canvas4agents/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createStudioBackend } from './backend.js'
import { createReviewLinks, type ReviewLinks } from './review-links.js'

// Review links carry other people's words: no failure on either side may lose or repeat them.

const O = 'https://review.example'
type Message = {
  id: string
  authorName: string
  authorAvatar: null
  body: string
  createdAt: string
}
type Comment = Message & {
  artboardId: string
  path: string
  target: { tag: string; label: string; text: string }
  resolvedAt: string | null
  replies: Message[]
}

/** The review service, in memory. */
class Service {
  approved = false
  link: {
    slug: string
    body: { title: string; artboards: { id: string; html: string }[] }
  } | null = null
  comments: Comment[] = []
  calls: string[] = []
  /** Answers instead of the route, once per match. */
  fail = new Map<string, () => Response>()
  #count = 0

  add(body: string, artboardId = 'home'): Comment {
    const comment = {
      ...this.message(body, 'Maria'),
      artboardId,
      path: '0',
      target: { tag: 'h1', label: 'Heading 1', text: 'Home' },
      resolvedAt: null,
      replies: [],
    }
    this.comments.push(comment)
    return comment
  }
  message(body: string, authorName: string): Message {
    const id = `m${++this.#count}`
    const createdAt = new Date(1_800_000_000_000 + this.#count * 1000).toISOString()
    return { id, authorName, authorAvatar: null, body, createdAt }
  }
  fetch: typeof fetch = async (input, init) => {
    const { pathname } = new URL(String(input))
    const key = `${init?.method} ${pathname}`
    this.calls.push(key)
    for (const [match, answer] of this.fail) {
      if (!key.includes(match)) continue
      this.fail.delete(match)
      return answer()
    }
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    const error = (status: number, code: string) =>
      Response.json({ error: code, message: code }, { status })
    if (pathname === '/api/auth/device/code') {
      return Response.json({
        device_code: 'd',
        user_code: 'ABCD1234',
        verification_uri_complete: `${O}/connect?user_code=ABCD1234`,
        expires_in: 60,
        interval: 0.01,
      })
    }
    if (pathname === '/api/auth/device/token') {
      return this.approved
        ? Response.json({ access_token: 'secret' })
        : error(400, 'authorization_pending')
    }
    if (new Headers(init?.headers).get('authorization') !== 'Bearer secret') {
      return error(401, 'sign_in')
    }
    if (pathname === '/api/me') return Response.json({ user: { name: 'João' } })
    if (key === 'POST /api/links') {
      this.link = { slug: 's1', body }
      return Response.json({ slug: 's1', url: `${O}/r/s1`, updatedAt: 1 }, { status: 201 })
    }
    if (!this.link || !pathname.startsWith('/api/links/s1')) return error(404, 'link_gone')
    const id = pathname.split('/')[5]
    if (pathname === '/api/links/s1') {
      if (init?.method === 'DELETE') {
        this.link = null
        this.comments = []
        return new Response(null, { status: 204 })
      }
      this.link.body = body
      return Response.json({ slug: 's1', url: `${O}/r/s1`, updatedAt: 2 })
    }
    if (init?.method === 'GET') return Response.json({ version: 1, comments: this.comments })
    const comment = this.comments.find((entry) => entry.id === (id ?? body.parentId))
    if (!comment) return error(404, 'comment_gone')
    if (init?.method === 'PATCH') {
      comment.resolvedAt = body.resolved ? new Date().toISOString() : null
      return new Response(null, { status: 204 })
    }
    const reply = this.message(body.body, 'João')
    comment.replies.push(reply)
    return Response.json(reply, { status: 201 })
  }
}

let dir: string
let workspace: Workspace
let file: CanvasFile
let service: Service
let review: ReviewLinks
const store = () => path.join(dir, 'config', 'review-links.json')
const comments = async () => (await file.comments()) as CanvasComment[]
const first = async () => (await comments())[0] as CanvasComment
const change = (edit: (comment: CanvasComment) => CanvasComment) =>
  file.updateComments((list) => (list as CanvasComment[]).map(edit))
const reply = (id: string, body: string, author: 'user' | 'assistant' = 'user') => ({
  id,
  author,
  authorName: null,
  body,
  createdAt: '2030-01-01T00:00:00.000Z',
})

async function signIn() {
  service.approved = true
  await review.signIn()
  await expect.poll(async () => (await review.status(file)).account).toBe('João')
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'c4a-review-'))
  workspace = new Workspace()
  file = await workspace.open(path.join(dir, 'site')).createFile('Main')
  await file.create([
    { name: 'Home', html: '<h1>Home</h1>' },
    { name: 'About', html: '<h1>About</h1>' },
  ])
  service = new Service()
  review = createReviewLinks({ url: O, file: store(), fetch: service.fetch, interval: 1e9 })
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('before the person signs in', () => {
  it('asks the service for nothing, however long the Studio is open', async () => {
    review = createReviewLinks({ url: O, file: store(), fetch: service.fetch, interval: 0 })
    const backend = createStudioBackend({ workspace, review })
    const mine = { id: 'mine', artboardId: 'home', body: 'Mine', createdAt: '' }
    await backend.saveComments({ file: file.key, comments: [mine] })
    for (let poll = 0; poll < 5; poll++) {
      const { projects } = await backend.state({})
      expect(projects[0]?.share).toEqual({})
      await backend.comments({ file: file.key })
    }
    // Not even when asked to: these need the account first.
    await expect(backend.share({ file: file.key, artboards: ['home'] })).rejects.toThrow(/Sign in/)
    await expect(backend.stopSharing({ file: file.key })).rejects.toThrow(/Sign in/)
    await expect(review.sync(file)).rejects.toThrow(/Sign in/)
    await backend.signOutOfShare({})
    expect(service.calls).toEqual([])
    await backend.signInToShare({})
    expect(service.calls[0]).toBe('POST /api/auth/device/code')
  })

  it('stops asking after a sign-out, with a link still there', async () => {
    review = createReviewLinks({ url: O, file: store(), fetch: service.fetch, interval: 0 })
    await signIn()
    await review.share(file, ['home'])
    await review.status(file)
    await review.sync(file)
    await review.signOut()
    service.calls = []
    for (let poll = 0; poll < 5; poll++) {
      expect((await review.status(file)).link?.url).toBe(`${O}/r/s1`)
    }
    expect(service.calls).toEqual([])
  })

  it('opens the Studio when the file of the links is damaged, and leaves it as it is', async () => {
    await signIn()
    await writeFile(store(), '{ broken')
    const { projects } = await createStudioBackend({ workspace, review }).state({})
    expect(projects[0]?.share?.error).toMatch(/Could not read your review links/)
    await expect(review.share(file, ['home'])).rejects.toThrow()
    expect(await readFile(store(), 'utf8')).toBe('{ broken')
  })
})

describe('account', () => {
  it('waits for the approval, and keeps the token private and out of the project', async () => {
    const started = await review.signIn()
    expect(started).toEqual({ code: 'ABCD1234', url: `${O}/connect?user_code=ABCD1234` })
    expect(await review.status(file)).toEqual({ signIn: started })
    service.approved = true
    await expect.poll(async () => await review.status(file)).toEqual({ account: 'João' })
    expect((await stat(store())).mode & 0o777).toBe(0o600)
    // Another service never gets this one's token.
    const other = createReviewLinks({ url: 'https://other.example', file: store() })
    expect(await other.status(file)).toEqual({})
  })

  it('refuses an address without https, and a sign-in page of another site', async () => {
    expect(() => createReviewLinks({ url: 'http://review.example' })).toThrow(/https/)
    service.fail.set('device/code', () =>
      Response.json({ verification_uri_complete: 'https://evil.example', expires_in: 1 }),
    )
    await expect(review.signIn()).rejects.toThrow(/wrong address/)
  })

  it('says so when the account is no longer valid, and keeps the link', async () => {
    await signIn()
    await review.share(file, ['home'])
    service.fail.set('/comments', () => Response.json({ error: 'sign_in' }, { status: 401 }))
    await expect(review.sync(file)).rejects.toThrow(/Sign in again/)
    const status = await review.status(file)
    expect(status.account).toBeUndefined()
    expect(status.link?.url).toBe(`${O}/r/s1`)
    expect(status.error).toMatch(/Sign in again/)
  })
})

describe('link', () => {
  it('sends only the artboards chosen, and tells what changed since', async () => {
    await signIn()
    await review.share(file, ['home'])
    expect(service.link?.body.artboards.map((item) => item.id)).toEqual(['home'])
    expect((await review.status(file)).link?.changed).toEqual([])
    const before = await file.read('home')
    await file.write('home', '<h1>New</h1>', {
      baseVersion: before?.version ?? '',
      editedBy: 'human',
    })
    expect((await review.status(file)).link?.changed).toEqual(['home'])
    await review.share(file, ['home'])
    expect(service.link?.body.artboards[0]?.html).toBe('<h1>New</h1>')
    expect((await review.status(file)).link?.changed).toEqual([])
    // The link opens the designs: it is not written in the project.
    expect(await readFile(path.join(file.root, 'canvas.json'), 'utf8')).not.toContain('s1')
  })

  it('stops only with the last comments here, and keeps them', async () => {
    await signIn()
    await review.share(file, ['home'])
    service.add('Orange, please')
    service.fail.set('GET /api/links/s1/comments', () => new Response('', { status: 500 }))
    await expect(review.stop(file)).rejects.toThrow()
    expect(service.link).not.toBeNull()
    await review.stop(file)
    expect(service.link).toBeNull()
    expect((await review.status(file)).link).toBeUndefined()
    const kept = await first()
    expect(kept).toMatchObject({ body: 'Orange, please', fromReviewLink: true })
    expect(kept.review ?? kept.access).toBeUndefined()
  })
})

describe('a canvas that moves', () => {
  it('keeps its link and its comments, also when the move was made without the Studio', async () => {
    await signIn()
    await review.share(file, ['home'])
    service.add('Orange, please')
    await review.sync(file)
    await mkdir(path.join(dir, 'site'), { recursive: true })
    // Another process moves it twice: nobody told the links.
    const other = new Workspace().open(path.join(dir, 'site'))
    for (const to of ['project', 'computer', 'project'] as const) await other.move(to)
    await workspace.open(path.join(dir, 'site')).sync(0)
    expect(file.root).toBe(path.join(dir, 'site/.canvas4agents/files/main'))
    expect((await review.status(file)).link?.url).toBe(`${O}/r/s1`)
    expect(await first()).toMatchObject({ body: 'Orange, please' })
    // The status started a sync: the next one is another.
    await review.sync(file)
    service.add('And bigger')
    await review.sync(file)
    expect(await comments()).toHaveLength(2)
    expect(Object.keys(JSON.parse(await readFile(store(), 'utf8')).links)).toEqual([file.root])
    await review.stop(file)
    expect(service.link).toBeNull()
    expect((await review.status(file)).link).toBeUndefined()
  })

  it('sends a reply once when two servers sync the same link', async () => {
    await signIn()
    await review.share(file, ['home'])
    const remote = service.add('Orange, please')
    await review.sync(file)
    await change((comment) => ({ ...comment, replies: [reply('r1', 'Done')] }))
    const second = createReviewLinks({ url: O, file: store(), fetch: service.fetch, interval: 1e9 })
    const same = await new Workspace().open(path.join(dir, 'site')).createFile('Main')
    await Promise.all([review.sync(file), second.sync(same)])
    expect(remote.replies.map((item) => item.body)).toEqual(['Done'])
  })
})

describe('comments', () => {
  beforeEach(async () => {
    await signIn()
    await review.share(file, ['home', 'about'])
  })

  it('brings them for the person and marks them for the agent', async () => {
    service.add('Orange, please')
    await review.sync(file)
    expect(await first()).toMatchObject({ authorName: 'Maria', body: 'Orange, please' })
    expect((await file.liveComments())[0]).toMatchObject({ fromReviewLink: true })
  })

  it('keeps what others wrote out of the project, also after the link stops', async () => {
    const inProject = () => readFile(path.join(file.root, 'comments.json'), 'utf8').catch(() => '')
    await file.saveComments([{ id: 'mine', artboardId: 'home', body: 'Mine', createdAt: '' }])
    service.add('Orange, please')
    await review.sync(file)
    expect(await comments()).toHaveLength(2)
    expect(await inProject()).toContain('Mine')
    expect(await inProject()).not.toMatch(/Orange|Maria/)
    expect((await stat(file.privateComments)).mode & 0o777).toBe(0o600)
    await review.stop(file)
    expect(await comments()).toHaveLength(2)
    expect(await inProject()).not.toMatch(/Orange|Maria/)
  })

  it('moves out of the project what an earlier version saved there', async () => {
    service.add('Orange, please')
    await review.sync(file)
    const text = await readFile(file.privateComments, 'utf8')
    await rm(file.privateComments)
    await writeFile(path.join(file.root, 'comments.json'), text)
    expect(await comments()).toHaveLength(1)
    await review.sync(file)
    expect(await comments()).toHaveLength(1)
    expect(await readFile(path.join(file.root, 'comments.json'), 'utf8')).toBe('[]\n')
    expect(await readFile(file.privateComments, 'utf8')).toBe(text)
  })

  it('sends a reply and a resolve once, and never the replies of the agent', async () => {
    const remote = service.add('Orange, please')
    await review.sync(file)
    await change((comment) => ({
      ...comment,
      resolvedAt: '2030-01-01T00:00:00.000Z',
      replies: [reply('r1', 'Done'), reply('a1', 'I changed the CSS', 'assistant')],
    }))
    await review.sync(file)
    await review.sync(file)
    expect(remote.replies.map((item) => item.body)).toEqual(['Done'])
    expect(remote.resolvedAt).toBeTruthy()
    expect((await first()).replies?.map((item) => item.body).sort()).toEqual([
      'Done',
      'I changed the CSS',
    ])
    expect(service.calls.filter((call) => call.startsWith('PATCH'))).toHaveLength(1)
  })

  it('does not repeat what was sent when the sync fails halfway', async () => {
    const remote = service.add('Orange, please')
    await review.sync(file)
    await change((comment) => ({ ...comment, replies: [reply('r1', 'One')] }))
    service.fail.set('GET /api/links/s1/comments', () => new Response('', { status: 500 }))
    await expect(review.sync(file)).rejects.toThrow()
    await review.sync(file)
    expect(remote.replies.map((item) => item.body)).toEqual(['One'])
  })

  it('takes a failure or an odd answer for what it is, not for "no comments"', async () => {
    service.add('Orange, please')
    await review.sync(file)
    service.fail.set('GET /api/links/s1/comments', () => Response.json({}))
    await expect(review.sync(file)).rejects.toThrow()
    expect(await comments()).toHaveLength(1)
    await writeFile(path.join(file.root, 'comments.json'), '{ broken')
    await expect(review.sync(file)).rejects.toThrow()
    expect(service.comments).toHaveLength(1)
  })

  it('drops one deleted on the review page and leaves the others', async () => {
    const mine = { id: 'mine', artboardId: 'home', body: 'Mine', createdAt: '' }
    await file.saveComments([mine])
    service.add('One')
    service.add('Two')
    await review.sync(file)
    service.comments.shift()
    await review.sync(file)
    expect((await comments()).map((comment) => comment.body)).toEqual(['Mine', 'Two'])
  })

  it('a page that saves an older list loses nothing and sends nothing twice', async () => {
    const backend = createStudioBackend({ workspace, review })
    const remote = service.add('Orange, please')
    await review.sync(file)
    const old = await comments()
    // The page replies; the reply goes to the link; then the page saves its older list again.
    const written = old.map((comment) => ({ ...comment, replies: [reply('r1', 'Done')] }))
    await backend.saveComments({ file: file.key, comments: written })
    await review.sync(file)
    service.add('Another')
    await review.sync(file)
    await backend.saveComments({ file: file.key, comments: written })
    await review.sync(file)
    expect(remote.replies).toHaveLength(1)
    expect((await comments()).map((comment) => comment.replies?.length)).toEqual([1, 0])
    await backend.saveComments({ file: file.key, comments: [] })
    expect(await comments()).toHaveLength(2)
  })
})
