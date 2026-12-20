import { afterEach, describe, expect, test, vi } from 'vitest'
import type { StudioOutMessage } from '../api.js'
import {
  batchText,
  CONTEXT_ONLY,
  type McpHostApp,
  mcpHostAdapter,
  referenceText,
} from './mcp-host.js'

// The person talks to the agent from the Studio inside the chat: a note they send must start a
// turn with what they pointed at, what they select must reach the agent's context without a
// message, and a host that offers only one of the two must still be told honestly.

type Capabilities = ReturnType<McpHostApp['getHostCapabilities']>

function fakeApp(capabilities: Capabilities, options: { approve?: () => Promise<void> } = {}) {
  const messages: string[] = []
  const contexts: { text: string; structured: Record<string, unknown> | undefined }[] = []
  const downloads: { uri: string; mimeType?: string; blob: string }[] = []
  const app: McpHostApp = {
    getHostCapabilities: () => capabilities,
    async sendMessage(params) {
      await options.approve?.()
      messages.push(params.content.map((block) => block.text).join('\n'))
      return {}
    },
    async updateModelContext(params) {
      contexts.push({
        text: params.content?.map((block) => block.text).join('\n') ?? '',
        structured: params.structuredContent,
      })
      return {}
    },
    async downloadFile(params) {
      downloads.push(...params.contents.map((item) => item.resource))
      return {}
    },
    async openLink() {
      return {}
    },
  }
  return { app, messages, contexts, downloads }
}

const BOTH = { message: { text: {} }, updateModelContext: { text: {} } }

const comment = (id: string, message: string): StudioOutMessage => ({
  type: 'comment',
  artboard: 'main:home',
  name: 'Home',
  file: 'Main',
  project: 'site',
  commentId: id,
  message,
  nodeId: '0.1',
  tag: 'h1',
  note: { title: 'Comment on Home', text: `Comment ${id} on artboard "Home": ${message}` },
})

const selection = (nodeId: string): StudioOutMessage => ({
  type: 'selection',
  artboard: 'main:home',
  name: 'Home',
  project: 'site',
  nodeId,
  tag: 'h1',
  note: { title: 'Home: h1', text: `Selected in artboard "Home": element nodeId "${nodeId}"` },
})

afterEach(() => vi.useRealTimers())

describe('mcpHostAdapter', () => {
  test('a comment for the agent starts a turn with its note', async () => {
    vi.useFakeTimers()
    const { app, messages } = fakeApp(BOTH)
    const host = mcpHostAdapter(app, { hostName: 'Example Chat' })
    expect(host.chat).toBe(true)
    expect(host.sendNotice).toContain('Example Chat asks')
    const sent = host.post(comment('c1', 'Make it bigger'))
    await vi.advanceTimersByTimeAsync(300)
    await expect(sent).resolves.toBe(true)
    expect(messages).toEqual(['Comment c1 on artboard "Home": Make it bigger'])
  })

  test('notes sent together, or while the host waits for the person, go as one message', async () => {
    vi.useFakeTimers()
    let allow: () => void = () => {}
    const { app, messages } = fakeApp(BOTH, {
      approve: () => new Promise<void>((resolve) => (allow = resolve)),
    })
    const host = mcpHostAdapter(app)
    const first = host.post(comment('c1', 'Bigger'))
    const second = host.post(comment('c2', 'Bolder'))
    await vi.advanceTimersByTimeAsync(300)
    // The person has not allowed the first message yet: these two wait for it, together.
    const third = host.post(comment('c3', 'Warmer'))
    const fourth = host.post({
      type: 'design',
      command: 'polish',
      project: 'site',
      file: 'Main',
      artboard: 'main:home',
      name: 'Home',
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(messages).toEqual([])
    allow()
    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
    await vi.advanceTimersByTimeAsync(0)
    allow()
    await expect(Promise.all([third, fourth])).resolves.toEqual([true, true])
    expect(messages).toHaveLength(2)
    expect(messages[0]).toMatch(/^2 notes from the canvas4agents Studio:/)
    expect(messages[0]).toContain('1. Comment on Home\nComment c1 on artboard "Home": Bigger')
    expect(messages[0]).toContain('2. Comment on Home\nComment c2')
    expect(messages[1]).toContain('Comment c3')
    expect(messages[1]).toContain('Do a polish pass on the artboard "Home" (id main:home)')
  })

  test('the selection and the comments left reach the context once it settles, replacing the last', async () => {
    vi.useFakeTimers()
    const { app, contexts, messages } = fakeApp(BOTH)
    const host = mcpHostAdapter(app, { contextDelay: 400 })
    host.post({ type: 'hello', project: 'site', file: 'main' })
    host.post(selection('0'))
    await vi.advanceTimersByTimeAsync(200)
    host.post(selection('0.1'))
    host.post({
      type: 'comments',
      project: 'site',
      file: 'main',
      comments: [comment('c9', 'Too generic') as Record<string, unknown>],
    })
    await vi.advanceTimersByTimeAsync(400)
    expect(contexts).toHaveLength(1)
    const text = contexts[0]?.text ?? ''
    expect(text.startsWith(CONTEXT_ONLY)).toBe(true)
    expect(text).toContain(
      'Currently selected (what "this" means if their message says "this"): the element with nodeId "0.1" in the artboard "Home" (id main:home)',
    )
    expect(text).not.toContain('nodeId "0"')
    // Facts, not orders: the selection's own note (for a message they send) is not in it.
    expect(text).not.toContain('Selected in artboard')
    expect(text).not.toMatch(/\b(Pass|Continue from|before arranging)\b/)
    expect(contexts[0]?.text).toContain('Comment c9 on artboard "Home": Too generic')
    expect(contexts[0]?.structured).toMatchObject({
      studio: {
        project: 'site',
        file: 'main',
        selection: { nodeId: '0.1', tag: 'h1' },
        comments: [{ commentId: 'c9' }],
      },
    })
    const studio = contexts[0]?.structured?.studio as { selection?: object } | undefined
    expect(studio?.selection).not.toHaveProperty('note')
    // Nothing new: no call. Cleared: a new block that says so.
    host.post(selection('0.1'))
    await vi.advanceTimersByTimeAsync(400)
    expect(contexts).toHaveLength(1)
    host.post({ type: 'selection', project: 'site', artboard: null })
    await vi.advanceTimersByTimeAsync(400)
    expect(contexts.at(-1)?.text).toContain('Nothing selected now.')
    expect(messages).toEqual([])
  })

  test('without ui/message, a note goes to the context and the status says when it is seen', async () => {
    vi.useFakeTimers()
    const { app, contexts, messages } = fakeApp({ updateModelContext: { text: {} } })
    const host = mcpHostAdapter(app, { agentName: 'Agent', hostName: 'the chat' })
    expect(host.chat).toBe(true)
    expect(host.sendNotice).toBeUndefined()
    await expect(host.post(comment('c1', 'Bigger'))).resolves.toBe(
      'Agent sees this with your next message in the chat',
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(messages).toEqual([])
    expect(contexts.at(-1)?.text).toContain('Notes they sent to you from the Studio')
    expect(contexts.at(-1)?.text).toContain('Comment c1')
  })

  test('without context, the selection is not sent and says so; notes still start a turn', async () => {
    vi.useFakeTimers()
    const { app, contexts, messages } = fakeApp({ message: { text: {} } })
    const host = mcpHostAdapter(app)
    expect(host.post(selection('0'))).toBe(false)
    expect(host.post({ type: 'choice', artboard: 'main:a' })).toBe(false)
    const sent = host.post(comment('c1', 'Bigger'))
    await vi.advanceTimersByTimeAsync(300)
    await expect(sent).resolves.toBe(true)
    expect(contexts).toEqual([])
    expect(messages).toHaveLength(1)
  })

  test('Chat asks for the instruction where a message starts a turn; it leads the message', async () => {
    vi.useFakeTimers()
    const { app, messages } = fakeApp(BOTH)
    const host = mcpHostAdapter(app, { hostName: 'Example Chat' })
    expect(host.askInstruction).toBe(true)
    expect(host.instructionPlaceholder).toBe('Ask the agent about this… or type in Example Chat')
    const sent = host.post({
      ...selection('0.1'),
      type: 'element',
      instruction: 'Make it bolder',
    })
    await vi.advanceTimersByTimeAsync(300)
    await expect(sent).resolves.toBe(true)
    expect(messages).toEqual([
      'Make it bolder\n\nSelected in artboard "Home": element nodeId "0.1"',
    ])

    // A host whose handshake gives no name (or a blank one) is "the chat".
    expect(mcpHostAdapter(fakeApp(BOTH).app).instructionPlaceholder).toBe(
      'Ask the agent about this… or type in the chat',
    )
    expect(mcpHostAdapter(fakeApp(BOTH).app, { hostName: ' ' }).sendNotice).toBe(
      'Sending to the chat: allow the message if the chat asks you',
    )
    // Without context, the field does not point at the host's own input.
    const alone = mcpHostAdapter(fakeApp({ message: { text: {} } }).app)
    expect(alone.instructionPlaceholder).toBe('Ask the agent about this…')
    // Without ui/message, the note waits for the person's own message: no field.
    expect(mcpHostAdapter(fakeApp({ updateModelContext: {} }).app).askInstruction).toBeUndefined()
  })

  test('where Chat asks first, an element or artboard without an instruction opens no turn', async () => {
    vi.useFakeTimers()
    const { app, messages } = fakeApp(BOTH)
    const host = mcpHostAdapter(app)
    expect(host.post({ ...selection('0.1'), type: 'element' })).toBe(false)
    expect(host.post({ ...selection('0.1'), type: 'element', instruction: '  ' })).toBe(false)
    expect(
      host.post({ type: 'artboard', artboard: 'main:home', name: 'Home', project: 'site' }),
    ).toBe(false)
    // A comment is the person's own words: it still goes.
    const sent = host.post(comment('c1', 'Bigger'))
    await vi.advanceTimersByTimeAsync(300)
    await expect(sent).resolves.toBe(true)
    expect(messages).toEqual(['Comment c1 on artboard "Home": Bigger'])
  })

  test('kept proposals and moves reach the context as facts for reference', async () => {
    vi.useFakeTimers()
    const { app, contexts } = fakeApp(BOTH)
    const host = mcpHostAdapter(app)
    const choice = {
      type: 'choice',
      artboard: 'main:b',
      name: 'Pricing B',
      file: 'Main',
      group: 'Pricing',
      removed: ['Pricing A'],
      note: { title: 'Kept Pricing B', text: 'Continue from this one' },
    } as const
    const move = {
      type: 'move',
      artboard: 'main:b',
      name: 'Pricing B',
      place: 'row 2, column 1',
      note: { title: 'Moved Pricing B', text: 'before arranging artboards, get…' },
    } as const
    host.post(choice)
    host.post(move)
    await vi.advanceTimersByTimeAsync(0)
    const text = contexts.at(-1)?.text ?? ''
    expect(text.startsWith(CONTEXT_ONLY)).toBe(true)
    expect(text).toContain(
      'For reference: the person kept the proposal the artboard "Pricing B" (id main:b) in the file "Main", from the group "Pricing"; the other proposal (Pricing A) was deleted.',
    )
    expect(text).toContain(
      'For reference: the person moved the artboard "Pricing B" (id main:b) by hand; it is now in row 2, column 1. The layoutVersion known before is out of date',
    )
    expect(text).not.toMatch(/Continue from|before arranging/)
    expect(referenceText(move)).toMatch(/^For reference: /)
  })

  test('with neither, the Studio hides its chat actions', () => {
    const { app } = fakeApp({ openLinks: {} })
    const host = mcpHostAdapter(app)
    expect(host.chat).toBe(false)
    expect(host.post(comment('c1', 'Bigger'))).toBe(false)
    expect(host.download).toBeUndefined()
  })

  test('exports go through ui/download-file when offered', async () => {
    const { app, downloads } = fakeApp({ downloadFile: {} })
    const host = mcpHostAdapter(app, { hostName: 'Example Chat' })
    const answer = await host.download?.('home@2x.png', new Blob([new Uint8Array([1, 2, 3])]))
    expect(answer).toEqual({ name: 'home@2x.png', label: 'Saved home@2x.png through Example Chat' })
    expect(downloads).toEqual([
      { uri: 'file:///home%402x.png', mimeType: 'image/png', blob: 'AQID' },
    ])
  })

  test('one note is its text; several are numbered', () => {
    const one = comment('c1', 'A') as Parameters<typeof batchText>[0][number]
    expect(batchText([one])).toBe('Comment c1 on artboard "Home": A')
    expect(batchText([one, one]).split('\n')[0]).toBe('2 notes from the canvas4agents Studio:')
  })
})
