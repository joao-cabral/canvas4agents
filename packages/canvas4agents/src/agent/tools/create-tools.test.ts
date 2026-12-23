import { describe, expect, it } from 'vitest'
import { numberedName } from '../../export/files.js'
import { DesignFindings } from '../design-findings.js'
import { createMemoryStore, type MemoryStore } from '../store.js'
import {
  type CanvasTool,
  captureText,
  createCanvasTools,
  parseCaptureInput,
  parseCreateInput,
  parseExportInput,
  type ToolActivity,
} from './create-tools.js'
import { toolDescriptions } from './descriptions.js'
import {
  type LiveEditors,
  storeProject,
  type ToolArtboard,
  type ToolFile,
  type ToolProject,
} from './project.js'
import { validateInput } from './validate.js'

// The tools are what every agent host registers: ids must lead to the right file, a write must
// never pass the version check, new HTML that ignores a project component must say so, and the
// editor's cursor depends on the start and end events of each call.

/** A project of canvas files in memory. */
function memoryProject(files: Record<string, { id: string; html: string; name?: string }[]>) {
  const entries = new Map<string, { file: ToolFile; store: MemoryStore; order: ToolArtboard[] }>()
  const make = (name: string, documents: { id: string; html: string; name?: string }[]) => {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const store = createMemoryStore(documents)
    const order: ToolArtboard[] = documents.map((document) => ({
      id: document.id,
      name: document.name ?? document.id,
    }))
    const file: ToolFile = {
      slug,
      name,
      store,
      artboards: async () => order,
      create: async (inputs, group) =>
        inputs.map((input) => {
          const id = `${group ? `${group} ` : ''}${input.name}`
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
          store.set(id, input.html, { editedBy: 'agent', name: input.name })
          const artboard = { id, name: input.name, ...(group ? { group } : {}) }
          order.push(artboard)
          return artboard
        }),
      comments: async () => [
        {
          id: `c-${slug}`,
          documentId: order[0]?.id ?? '',
          nodeId: '0',
          target: { tag: 'h1', text: '' },
          body: `On ${name}`,
          authorName: null,
          createdAt: '',
          resolved: false,
          replies: [],
        },
      ],
    }
    entries.set(slug, { file, store, order })
    return file
  }
  for (const [name, documents] of Object.entries(files)) make(name, documents)
  let open: string | undefined
  const project: ToolProject = {
    files: async () => [...entries.values()].map((entry) => entry.file),
    file: async (ref) =>
      [...entries.values()].find(
        (entry) =>
          entry.file.slug === ref.toLowerCase() ||
          entry.file.name.toLowerCase() === ref.toLowerCase(),
      )?.file,
    createFile: async (name) => make(name, []),
    defaultFile: async () =>
      (open ? entries.get(open)?.file : undefined) ?? ([...entries.values()][0]?.file as ToolFile),
    setOpen: async (slug) => {
      open = slug
    },
  }
  return { project, store: (slug: string) => entries.get(slug)?.store as MemoryStore }
}

const tool = (tools: CanvasTool[], name: string) => {
  const found = tools.find((entry) => entry.name === name)
  if (!found) throw new Error(`no ${name}`)
  return found
}
const parse = (text: string) => JSON.parse(text)

const BUTTON = '<button data-component="Button" data-variant="primary" class="btn">Go</button>'

describe('createCanvasTools', () => {
  it('creates in a new file, qualifies ids and tells about components not reused', async () => {
    const { project, store } = memoryProject({
      Main: [{ id: 'home', html: '<h1 id="t">Home</h1>', name: 'Home' }],
      Components: [{ id: 'buttons', html: `<main>${BUTTON}</main>` }],
    })
    const events: ToolActivity[] = []
    const created: string[] = []
    const opened: string[] = []
    const tools = createCanvasTools({
      project,
      onActivity: (event) => events.push(event),
      onCreated: (_call, _file, artboards) => created.push(...artboards.map((entry) => entry.id)),
      openEditor: async (file) => {
        opened.push(file.slug)
      },
    })
    const result = await tool(tools, 'canvas_create').run(
      {
        file: 'Landing',
        group: 'Hero',
        artboards: [
          { name: 'A', html: '<button class="btn">Buy</button>' },
          { name: 'B', html: '<p>b</p>' },
        ],
      },
      { id: 'call-1' },
    )
    expect(result.text).toContain('Created 2 artboards in the canvas file "Landing"')
    expect(result.text).toContain('- landing:hero-a: Hero · A')
    expect(result.text).toMatch(/looks like the project component Button/)
    expect(created).toEqual(['hero-a', 'hero-b'])
    expect(opened).toEqual(['landing'])
    expect(events.map((event) => [event.phase, event.action, event.artboard ?? ''])).toEqual([
      ['start', 'create', ''],
      ['end', 'create', 'hero-a'],
      ['end', 'create', 'hero-b'],
    ])

    // The file just created is the default now.
    const list = parse((await tool(tools, 'canvas_list').run({})).text)
    expect(list.defaultFile).toBe('landing')
    expect(list.files.map((file: { file: string }) => file.file)).toEqual([
      'main',
      'components',
      'landing',
    ])
    expect(list.files[0].artboards[0]).toMatchObject({
      id: 'main:home',
      name: 'Home',
      editedBy: 'human',
    })
    expect(store('landing')).toBeDefined()
  })

  it('finds an artboard by qualified id, by file or in the one file that has it', async () => {
    const { project } = memoryProject({
      Main: [{ id: 'home', html: '<h1>Main</h1>' }],
      Landing: [{ id: 'pricing', html: '<h1>Pricing</h1>' }],
    })
    const tools = createCanvasTools({ project })
    const read = (input: object) =>
      tool(tools, 'canvas_read')
        .run(input)
        .then((result) => parse(result.text))
    expect((await read({ id: 'landing:pricing' })).html).toBe('<h1>Pricing</h1>')
    expect((await read({ id: 'pricing', file: 'Landing' })).id).toBe('landing:pricing')
    expect((await read({ id: 'pricing' })).file).toBe('Landing')
    await expect(read({ id: 'x', file: 'Nope' })).rejects.toThrow(
      'No canvas file "Nope". The files are: Main (main), Landing (landing).',
    )
  })

  it('applies with the version check and reports a conflict as an error', async () => {
    const { project, store } = memoryProject({
      Main: [{ id: 'home', html: '<h1 id="t">Home</h1>' }],
    })
    const events: ToolActivity[] = []
    const tools = createCanvasTools({ project, onActivity: (event) => events.push(event) })
    const described = (await tool(tools, 'canvas_describe').run({ id: 'home' })).text
    const version = /version: (\S+)/.exec(described)?.[1] ?? ''
    const ok = await tool(tools, 'canvas_apply').run({
      id: 'main:home',
      baseVersion: version,
      operations: [{ op: 'setText', selector: '#t', content: 'New' }],
    })
    expect(parse(ok.text)).toMatchObject({ status: 'ok' })
    expect(ok.isError).toBeUndefined()
    expect((await store('main').get('home'))?.html).toBe('<h1 id="t">New</h1>')
    expect(events.at(-1)).toMatchObject({
      action: 'edit',
      label: 'Writing the heading',
      phase: 'end',
      ok: true,
      target: { nodeId: '0' },
    })

    const stale = await tool(tools, 'canvas_apply').run({
      id: 'home',
      baseVersion: version,
      operations: [{ op: 'remove', selector: '#t' }],
    })
    expect(stale.isError).toBe(true)
    expect(parse(stale.text)).toMatchObject({ status: 'conflict' })
    expect(events.at(-1)).toMatchObject({ phase: 'end', ok: false })
  })

  it('reads saved comments without an editor, and lists the components', async () => {
    const { project } = memoryProject({
      Main: [{ id: 'home', html: '<h1>Home</h1>' }],
      Components: [{ id: 'buttons', html: `<main>${BUTTON}</main>` }],
    })
    const tools = createCanvasTools({ project })
    const { comments } = parse((await tool(tools, 'canvas_comments').run({ file: 'main' })).text)
    expect(comments).toEqual([expect.objectContaining({ artboard: 'main:home', body: 'On Main' })])
    const all = parse((await tool(tools, 'canvas_comments').run({})).text)
    expect(all.comments).toHaveLength(2)
    const library = parse((await tool(tools, 'canvas_components').run({})).text)
    expect(library.components[0]).toMatchObject({ name: 'Button' })
    expect(library.components[0].variants[0]).toMatchObject({
      variant: 'primary',
      artboard: 'components:buttons',
    })
  })

  it('keeps plain ids for a plain store, and has no canvas_create without a way to create', async () => {
    const tools = createCanvasTools({
      project: storeProject(createMemoryStore([{ id: 'a:b.html', html: '<p>x</p>' }])),
    })
    expect(tools.map((entry) => entry.name)).not.toContain('canvas_create')
    const list = parse((await tool(tools, 'canvas_list').run({})).text)
    expect(list.files[0].artboards[0].id).toBe('a:b.html')
    expect(parse((await tool(tools, 'canvas_read').run({ id: 'a:b.html' })).text).html).toBe(
      '<p>x</p>',
    )
  })
})

describe('editor address', () => {
  it('gives the editor address in create, list and a missing-editor error', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const tools = createCanvasTools({
      project,
      editorUrl: (file) => `http://127.0.0.1:5000/?file=${file.slug}`,
      options: { editorName: 'the Studio' },
    })
    const created = await tool(tools, 'canvas_create').run({
      file: 'Landing',
      artboards: [{ name: 'Hero', html: '<h1>Hi</h1>' }],
    })
    expect(created.text).toContain(
      'The user sees them in the Studio at http://127.0.0.1:5000/?file=landing (share this link',
    )
    const list = parse((await tool(tools, 'canvas_list').run({})).text)
    expect(list.editorUrl).toBe('http://127.0.0.1:5000/?file=landing')
  })

  it('says nothing more without an address', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const tools = createCanvasTools({ project })
    const created = await tool(tools, 'canvas_create').run({
      artboards: [{ name: 'Hero', html: '<h1>Hi</h1>' }],
    })
    expect(created.text).not.toContain('share this link')
    expect(parse((await tool(tools, 'canvas_list').run({})).text).editorUrl).toBeUndefined()
    expect(tool(tools, 'canvas_list').description).not.toContain('editorUrl')
    expect(tool(tools, 'canvas_capture').description).not.toContain('where the user opens it')
    await expect(tool(tools, 'canvas_capture').run({ id: 'main:home' })).rejects.toThrow(
      'The editor is not connected. Ask the user to open it with its live session on and try again.',
    )
  })

  it("never mentions a link when the address is the host's own panel", async () => {
    // The host gives editorUrl for its embedded panel: the user cannot open it by a link.
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const tools = createCanvasTools({
      project,
      editorUrl: () => 'http://127.0.0.1:5000/',
      options: { editorName: 'the Studio panel', editorLink: 'none' },
    })
    const created = await tool(tools, 'canvas_create').run({
      artboards: [{ name: 'Hero', html: '<h1>Hi</h1>' }],
    })
    expect(created.text).toContain(
      'The user sees them in the Studio panel. Wait for their feedback',
    )
    expect(created.text).not.toContain('http://')
    expect(parse((await tool(tools, 'canvas_list').run({})).text).editorUrl).toBeUndefined()
    for (const name of ['canvas_list', 'canvas_capture'] as const) {
      expect(tool(tools, name).description).not.toMatch(/editorUrl|where the user opens it/)
    }
    const notConnected = 'The Studio panel is not connected. Ask the user to open it and try again.'
    await expect(tool(tools, 'canvas_capture').run({ id: 'main:home' })).rejects.toThrow(
      notConnected,
    )
    await expect(
      tool(tools, 'canvas_reply_comment').run({ commentId: 'c-main', body: 'Done' }),
    ).rejects.toThrow(notConnected)
  })

  it('shares the address in every text by default', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const tools = createCanvasTools({ project, editorUrl: () => 'http://127.0.0.1:5000/' })
    expect(tool(tools, 'canvas_list').description).toContain('`editorUrl` is the address')
    expect(tool(tools, 'canvas_capture').description).toContain('where the user opens it')
    await expect(
      tool(tools, 'canvas_reply_comment').run({ commentId: 'c-main', body: 'Done' }),
    ).rejects.toThrow('Ask the user to open it (http://127.0.0.1:5000/) and try again.')
  })
})

describe('design brief', () => {
  // With a brief the agent is pointed to it and can read it; without one it is told not to invent
  // a style. A project that cannot read one gets no extra tool and no extra text.
  it('adds canvas_design_context and the brief rules when the project reads one', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const plain = createCanvasTools({ project })
    expect(plain.map((entry) => entry.name)).not.toContain('canvas_design_context')
    expect(tool(plain, 'canvas_create').description).not.toContain('DESIGN.md')

    const withBrief: ToolProject = {
      ...project,
      designContext: async () => ({ extra: { skills: { craft: true } } }),
    }
    const tools = createCanvasTools({
      project: withBrief,
      options: { briefSetup: 'the setup skill' },
    })
    expect(tool(tools, 'canvas_create').description).toContain(
      'canvas_design_context returns their summary',
    )
    expect(tool(tools, 'canvas_components').description).toContain(
      "read the project's DESIGN.md first",
    )
    const context = parse((await tool(tools, 'canvas_design_context').run({})).text)
    expect(context).toEqual({
      design: null,
      product: null,
      guidance:
        'This project has no DESIGN.md at its root: do not invent a style. Suggest setting one up first (the setup skill), or ask the user for the brand.',
      skills: { craft: true },
    })
    const created = await tool(tools, 'canvas_create').run({
      artboards: [{ name: 'About', html: '<h1>About</h1>' }],
    })
    expect(created.text).toContain('no DESIGN.md at its root')

    const briefed = createCanvasTools({
      project: {
        ...project,
        designContext: async () => ({
          design: {
            path: '/p/DESIGN.md',
            bytes: 10,
            sections: ['Colors'],
            summary: '## Colors',
            truncated: false,
          },
        }),
      },
    })
    const done = await tool(briefed, 'canvas_create').run({
      artboards: [{ name: 'X', html: '<p>x</p>' }],
    })
    expect(done.text).not.toContain('DESIGN.md')
    expect(parse((await tool(briefed, 'canvas_design_context').run({})).text).design).toMatchObject(
      {
        path: '/p/DESIGN.md',
        summary: '## Colors',
      },
    )
  })
})

describe('texts and input checks', () => {
  it('names the editor, the proposals rule and the components file', () => {
    const texts = toolDescriptions({
      proposals: 2,
      editorName: 'the Studio panel',
      componentsFile: 'Library',
      notes: { canvas_create: 'Read DESIGN.md first.' },
    })
    expect(texts.canvas_create).toContain('make 2 proposals in one call')
    expect(texts.canvas_create).toMatch(/Read DESIGN\.md first\.$/)
    expect(texts.canvas_list).toContain('in the Studio panel while you work')
    expect(texts.canvas_components).toContain('canvas file "Library"')
    expect(toolDescriptions().canvas_create).toContain('Make one design per screen')
  })

  it('explains a bad input', () => {
    const [create] = createCanvasTools({ project: memoryProject({ Main: [] }).project })
    if (!create) throw new Error('no tool')
    expect(validateInput(create.input, {})).toBe('input.artboards is required.')
    expect(validateInput(create.input, { artboards: [] })).toBe(
      'input.artboards needs at least 1 item(s).',
    )
    expect(validateInput(create.input, { artboards: [{ name: 'A', html: 'x', width: 100 }] })).toBe(
      'input.artboards[0].width must be at least 240.',
    )
    expect(validateInput(create.input, { artboards: [{ name: 'A', html: 'x' }], extra: 1 })).toBe(
      'input.extra is not a known field.',
    )
    expect(validateInput(create.input, { artboards: [{ name: 'A', html: 'x' }] })).toBeUndefined()
  })

  // A host may run the tools without checking their schema: the tools refuse a size they cannot
  // honour instead of silently using another.
  it('refuses widths and capture sizes outside their range, even without the schema check', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const tools = createCanvasTools({ project })
    const ids = async () =>
      parse((await tool(tools, 'canvas_list').run({})).text).files[0].artboards.map(
        (artboard: { id: string }) => artboard.id,
      )
    for (const width of [200, 390.5, '390', 5000]) {
      await expect(
        tool(tools, 'canvas_create').run({
          artboards: [{ name: 'Phone', html: '<p>x</p>', width }],
        }),
      ).rejects.toThrow(/^Artboard 1 has the width .*: pass a whole number of px from 240 to 3840/)
    }
    expect(await ids()).toEqual(['main:home'])
    expect(
      parseCreateInput({ artboards: [{ name: 'Phone', html: '<p>x</p>', width: 240 }] }).artboards,
    ).toEqual([{ name: 'Phone', html: '<p>x</p>', width: 240 }])

    await expect(tool(tools, 'canvas_capture').run({ id: 'home', width: 32 })).rejects.toThrow(
      'The image width 32 is not a whole number of px from 64 to 1024',
    )
    await expect(
      tool(tools, 'canvas_capture').run({ id: 'home', rect: { x: 0, y: 0, width: 0, height: 10 } }),
    ).rejects.toThrow('is not a part of the page')
    expect(
      parseCaptureInput({ rect: { x: 0, y: 10, width: 300, height: 200 }, width: 512 }),
    ).toEqual({ rect: { x: 0, y: 10, width: 300, height: 200 }, width: 512 })
  })

  // A page too tall for one image is cropped at the bottom: the agent must not read a missing
  // footer as a missing section.
  it('says when the image leaves the bottom of a tall page out', () => {
    const image = { data: '', mimeType: 'image/webp', width: 410, height: 4096 }
    expect(captureText('home', image)).toBe('home: 410x4096 px')
    expect(captureText('home', { ...image, pageHeight: 14_000, shownHeight: 10_230 })).toBe(
      'home: 410x4096 px. Cropped: the page is 14000 px tall and the image shows its top 10230 px; the rest (such as a footer) is not in it.',
    )
  })
})

/** Live editors that show `shown` of a project, with no documents of their own. */
function fakeLive(shown: { project: string; file: string }, documents: MemoryStore) {
  const replies: string[] = []
  const view = (scope?: string): LiveEditors => {
    const mine = scope === undefined || scope === shown.project
    return {
      connected: true,
      shown: mine ? shown.file : undefined,
      capabilities: { capture: true, comments: true },
      list: async () => [],
      get: async () => undefined,
      put: async () => ({ ok: false }),
      collections: async () => (mine ? [{ slug: shown.file, name: shown.file, count: 1 }] : []),
      collection: async (ref) => (mine && ref === shown.file ? documents : undefined),
      capture: async () => ({ data: '', mimeType: 'image/png', width: 1, height: 1 }),
      comments: () => [],
      replyComment: async (commentId) => {
        replies.push(commentId)
        return false
      },
      forProject: (project) => view(project),
    }
  }
  return { live: view(), replies }
}

describe('built-in design check', () => {
  const html = '<html><body><a>🚀 Deals</a><div class="card"><b>Hi</b></div></body></html>'
  const setup = (corners: LiveEditors['corners'], builtInCheck?: boolean) => {
    const { project } = memoryProject({ Main: [] })
    const { live } = fakeLive({ project: 'p1', file: 'other' }, createMemoryStore([]))
    const store = new DesignFindings()
    const tools = createCanvasTools({
      project,
      live: {
        ...live,
        capabilities: { capture: true, comments: true, corners: true },
        ...(corners ? { corners } : {}),
      },
      designFindings: store,
      ...(builtInCheck === undefined ? {} : { options: { builtInCheck } }),
    })
    return { tools, store }
  }
  const create = (tools: ReturnType<typeof createCanvasTools>) =>
    tool(tools, 'canvas_create').run({ artboards: [{ name: 'Home', html, width: 390 }] })

  // Without a linter from the host the agent still hears about what the HTML shows and what an
  // open editor measures, at the artboard's own width.
  it('lists and keeps what the HTML shows and an editor measures', async () => {
    const asked: unknown[] = []
    const { tools, store } = setup(async (request) => {
      asked.push(request)
      return [{ path: '1', outer: 16, distance: 8, inner: 16 }]
    })
    const created = await create(tools)
    expect(created.text).toContain('Design check: 2 findings.')
    expect(created.text).toContain('warning nested-radius')
    expect(asked).toEqual([{ html, id: 'home', width: 390, collection: 'main' }])
    expect(store.of('', 'main').home?.map(({ rule, nodeId }) => [rule, nodeId])).toEqual([
      ['nested-radius', '1'],
      ['emoji-icon', '0'],
    ])
  })

  it('goes on without the corners when the editor fails, and is off when asked', async () => {
    const failing = setup(async () => {
      throw new Error('too slow')
    })
    expect((await create(failing.tools)).text).toContain('Design check: 1 finding.')
    const off = setup(async () => [{ path: '1', outer: 16, distance: 8, inner: 16 }], false)
    expect((await create(off.tools)).text).not.toContain('Design check')
  })
})

describe('live editors of several projects', () => {
  // The Studio shows one project at a time, and every project has a "main" file: the tools take
  // the editor's "main" for this project's only when the editor reports this project.
  it('takes the shown file as live only when the editor shows this project', async () => {
    const shown = createMemoryStore([{ id: 'home', html: '<h1>Live</h1>' }])
    const { live } = fakeLive({ project: 'p2', file: 'main' }, shown)
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Disk</h1>' }] })
    const other = createCanvasTools({ project: { ...project, key: 'p1' }, live })
    expect(parse((await tool(other, 'canvas_read').run({ id: 'main:home' })).text).html).toBe(
      '<h1>Disk</h1>',
    )
    expect(parse((await tool(other, 'canvas_list').run({})).text).editor).toBe(
      'open on another project',
    )

    const same = createCanvasTools({ project: { ...project, key: 'p2' }, live })
    expect(parse((await tool(same, 'canvas_read').run({ id: 'main:home' })).text).html).toBe(
      '<h1>Live</h1>',
    )
    expect(parse((await tool(same, 'canvas_list').run({})).text).editor).toBe(
      'open on the file "Main"',
    )

    // Without a key, the slug alone decides (as before).
    const unkeyed = createCanvasTools({ project, live })
    expect(parse((await tool(unkeyed, 'canvas_read').run({ id: 'main:home' })).text).html).toBe(
      '<h1>Live</h1>',
    )
  })
})

describe('capture and replies', () => {
  it('has capture and replies without a live editor, and says where to open it', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const tools = createCanvasTools({
      project,
      editorUrl: () => 'http://127.0.0.1:5000/',
      options: { editorName: 'the Studio' },
    })
    expect(tools.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['canvas_capture', 'canvas_reply_comment']),
    )
    await expect(tool(tools, 'canvas_capture').run({ id: 'home' })).rejects.toThrow(
      'The Studio is not connected. Ask the user to open it (http://127.0.0.1:5000/)',
    )
    await expect(
      tool(tools, 'canvas_reply_comment').run({ commentId: 'c-main', body: 'Done' }),
    ).rejects.toThrow('The Studio is not connected')
  })

  it('replies in the saved comments of a file the editor does not show', async () => {
    const { project } = memoryProject({
      Main: [{ id: 'home', html: '<h1>Home</h1>' }],
      Landing: [{ id: 'hero', html: '<h1>Hero</h1>' }],
    })
    const saved: { file: string; commentId: string; body: string }[] = []
    const replying = (file: ToolFile): ToolFile => ({
      ...file,
      replyComment: async (commentId, body) => {
        if (commentId !== `c-${file.slug}`) return false
        saved.push({ file: file.slug, commentId, body })
        return true
      },
    })
    const withReplies: ToolProject = {
      ...project,
      key: 'p1',
      files: async () => (await project.files()).map(replying),
      file: async (ref) => {
        const file = await project.file(ref)
        return file ? replying(file) : undefined
      },
    }
    const { live, replies } = fakeLive(
      { project: 'p1', file: 'main' },
      createMemoryStore([{ id: 'home', html: '<h1>Home</h1>' }]),
    )
    const tools = createCanvasTools({ project: withReplies, live })
    const result = await tool(tools, 'canvas_reply_comment').run({
      commentId: 'c-landing',
      body: 'Done',
    })
    expect(result.text).toBe('Replied.')
    expect(saved).toEqual([{ file: 'landing', commentId: 'c-landing', body: 'Done' }])
    expect(replies).toEqual([])
    await expect(
      tool(tools, 'canvas_reply_comment').run({ commentId: 'nope', file: 'landing', body: 'x' }),
    ).rejects.toThrow('No comment "nope" in the file "Landing"')
  })
})

describe('design check', () => {
  // The host's linter returns findings; the tools place them on elements, list them for the
  // agent and keep the latest per artboard for the editor.
  it('places, lists and keeps the findings, and still adds the plain check lines', async () => {
    const { project } = memoryProject({ Main: [] })
    const store = new DesignFindings()
    const tools = createCanvasTools({
      project: { ...project, key: 'p1' },
      designFindings: store,
      designCheck: async (written) =>
        written.flatMap((entry) => [
          {
            file: entry.file.slug,
            artboard: entry.id,
            rule: 'low-contrast',
            severity: 'warning' as const,
            message: 'Text is hard to read',
            selector: '.lead',
          },
          {
            file: entry.file.slug,
            artboard: entry.id,
            rule: 'tiny-text',
            severity: 'error' as const,
            message: 'Text under 12px',
            line: 3,
          },
        ]),
      check: async () => ['Plain line.'],
    })
    const created = await tool(tools, 'canvas_create').run({
      artboards: [
        {
          name: 'Home',
          html: '<html><body>\n<h1>Title</h1>\n<p class="small">Fine print</p>\n<p class="lead">Lead</p>\n</body></html>',
        },
      ],
    })
    expect(created.text).toContain('Design check: 2 findings.')
    expect(created.text).toContain(
      '- error tiny-text: Text under 12px (element 1)\n- warning low-contrast: Text is hard to read (element 2)',
    )
    expect(created.text).toContain('Plain line.')
    expect(store.of('p1', 'main').home).toEqual([
      expect.objectContaining({ rule: 'low-contrast', nodeId: '2' }),
      expect.objectContaining({ rule: 'tiny-text', nodeId: '1' }),
    ])
  })

  it('groups a repeated rule in the result and keeps every finding for the editor', async () => {
    const { project } = memoryProject({ Main: [] })
    const store = new DesignFindings()
    const html = `<html><body><main>${'<p class="x">Fine print</p>'.repeat(40)}</main></body></html>`
    const tools = createCanvasTools({
      project: { ...project, key: 'p1' },
      designFindings: store,
      designCheck: async ([entry]) =>
        Array.from({ length: 40 }, (_, index) => ({
          file: entry?.file.slug ?? '',
          artboard: entry?.id ?? '',
          rule: 'tiny-text',
          severity: 'warning' as const,
          message: 'Text under 12px — hard to read',
          line: 1,
          column: html.indexOf('<p') + 1 + index * '<p class="x">Fine print</p>'.length,
          snippet: '<p class="x">',
        })),
    })
    const created = await tool(tools, 'canvas_create').run({
      artboards: [{ name: 'Home', html }],
    })
    expect(created.text).toContain(
      'Design check: 40 findings. Fix them with canvas_apply unless the brief or the user wants it so.\n- warning tiny-text ×40: Text under 12px: hard to read (first element 0.0)\n',
    )
    const kept = store.of('p1', 'main').home ?? []
    expect(kept).toHaveLength(40)
    expect(kept[39]).toMatchObject({ nodeId: '0.39', message: 'Text under 12px: hard to read' })
  })
})

/** A 2x1 RGB PNG, base64. */
const TINY_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADUlEQVR4nGP4zwAE/wEHAAH/4iOeWQAAAABJRU5ErkJggg=='

describe('canvas_capture through the capture hook', () => {
  // The Studio inside a chat cannot be reached live: the host's hook draws the capture there, and
  // its refusal (no Studio open) reaches the agent as is, without "open the editor".
  const image = { data: TINY_PNG, mimeType: 'image/png', width: 2, height: 1 }

  it("returns the hook's image with the file and the crop asked", async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const asked: unknown[] = []
    const tools = createCanvasTools({
      project,
      capture: async (file, id, options) => {
        asked.push([file.slug, id, options])
        return image
      },
    })
    const rect = { x: 0, y: 0, width: 100, height: 50 }
    const result = await tool(tools, 'canvas_capture').run({ id: 'main:home', rect, width: 640 })
    expect(result.image).toEqual(image)
    expect(result.text).toBe('main:home: 2x1 px')
    expect(asked).toEqual([['main', 'home', { rect, width: 640 }]])
  })

  it('asks for animation frames, and says what they show', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const motion = { times: [0, 300], count: 2, duration: 600, infinite: false }
    const asked: unknown[] = []
    let answer: object = { ...image, motion }
    const tools = createCanvasTools({
      project,
      capture: async (_file, _id, options) => {
        asked.push(options)
        return answer as typeof image
      },
    })
    const capture = (times: unknown) =>
      tool(tools, 'canvas_capture').run({ id: 'main:home', times })
    expect((await capture([0, 300])).text).toContain(
      'Frames at 0, 300 ms; 2 animations, over at 600 ms',
    )
    expect(asked).toEqual([{ times: [0, 300] }])
    answer = { ...image, motion: { ...motion, count: 0, duration: 0 } }
    expect((await capture([0, 300])).text).toContain('no CSS or Web Animations API animation')
    answer = image
    expect((await capture([0, 300])).text).toContain('older version')
    for (const times of [[], [-1], [0.5], [70_000], Array(9).fill(0), 300]) {
      await expect(capture(times)).rejects.toThrow('whole numbers of ms')
    }
  })

  it("gives the hook's reason, and goes on as before when the hook passes", async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', html: '<h1>Home</h1>' }] })
    const refusing = createCanvasTools({
      project,
      capture: async () => {
        throw new Error('The Studio in the chat is not open.')
      },
    })
    await expect(tool(refusing, 'canvas_capture').run({ id: 'main:home' })).rejects.toThrow(
      'The Studio in the chat is not open.',
    )
    const passing = createCanvasTools({ project, capture: async () => undefined })
    await expect(tool(passing, 'canvas_capture').run({ id: 'main:home' })).rejects.toThrow(
      'is not connected',
    )
  })
})

describe('canvas_export', () => {
  // Exports land in the project folder through the host's writeFile; HTML comes from the files,
  // PNG, SVG and PDF from the editor, which draws them.
  const setup = (options: { live?: 'export' | 'old' } = {}) => {
    const { project } = memoryProject({
      Main: [
        {
          id: 'home',
          name: 'Home',
          html: '<html><head><style>p{}</style></head><body><main><p>Hi</p></main></body></html>',
        },
        { id: 'pricing', name: 'Pricing', html: '<p>Plans</p>' },
      ],
    })
    const written = new Map<string, Uint8Array>()
    const requests: {
      id: string
      format: string
      scale?: number
      nodeId?: string
      transparent?: boolean
    }[] = []
    const outside = new Map<string, { data: Uint8Array; options: unknown }>()
    const withWrites: ToolProject = {
      ...project,
      // As writeFileAt: the folder must exist (here, ~/Desktop and /tmp/out).
      writeFileAt: async (path, data, options) => {
        if (!/^(~\/Desktop|\/tmp\/out)\//.test(path)) throw new Error('The folder does not exist.')
        outside.set(path, { data, options })
        return path.replace(/^~/, '/Users/ana')
      },
      // As writeProjectFile: a name taken gets -2, -3…, unless overwrite.
      writeFile: async (path, data, options) => {
        let where = path
        for (let count = 2; !options?.overwrite && written.has(where); count++) {
          where = numberedName(path, count)
        }
        written.set(where, data)
        return where
      },
    }
    let live: LiveEditors | undefined
    if (options.live) {
      const shown = fakeLive(
        { project: 'p1', file: 'main' },
        createMemoryStore([
          { id: 'home', html: '<p>Hi</p>' },
          { id: 'pricing', html: '<p>Plans</p>' },
        ]),
      ).live
      const exporting: LiveEditors = {
        ...shown,
        capabilities: {
          capture: true,
          comments: true,
          ...(options.live === 'export' ? { export: true } : {}),
        },
        forProject: () => exporting,
        exportArtboard: async (id, request) => {
          requests.push({ id, ...request })
          return {
            data: request.format === 'svg' ? btoa('<svg/>') : TINY_PNG,
            mimeType: request.format === 'svg' ? 'image/svg+xml' : 'image/png',
            width: 2,
            height: 1,
            pageWidth: 1280,
            pageHeight: 640,
            ...(id.endsWith('pricing') ? { missing: ['https://img.test/a.png'] } : {}),
          }
        },
      }
      live = exporting
    }
    const tools = createCanvasTools({
      project: { ...withWrites, key: 'p1' },
      ...(live ? { live } : {}),
      editorUrl: () => 'http://127.0.0.1:5000/',
      options: { editorName: 'the Studio' },
    })
    return { tools, written, requests, outside }
  }

  it('is there only when the project can write files', () => {
    const { project } = memoryProject({ Main: [] })
    expect(createCanvasTools({ project }).some((entry) => entry.name === 'canvas_export')).toBe(
      false,
    )
    expect(setup().tools.some((entry) => entry.name === 'canvas_export')).toBe(true)
  })

  it('exports HTML without an editor: every artboard, or one element as a page', async () => {
    const { tools, written } = setup()
    const all = await tool(tools, 'canvas_export').run({ format: 'html' })
    expect(all.text).toBe(
      'Exported 2 files:\n- .canvas4agents/exports/home.html\n- .canvas4agents/exports/pricing.html',
    )
    const element = await tool(tools, 'canvas_export').run({
      format: 'html',
      id: 'home',
      nodeId: '0.0',
      path: 'out',
    })
    expect(element.text).toContain('- out/home-0-0.html')
    const html = new TextDecoder().decode(written.get('out/home-0-0.html'))
    expect(html).toContain('<style>p{}</style>')
    expect(html).toContain('<main style="display:contents"><p>Hi</p></main>')
    await expect(
      tool(tools, 'canvas_export').run({ format: 'html', id: 'home', nodeId: '7' }),
    ).rejects.toThrow('No element 7 in')
    // Again: the files there stay, and the result gives the new names; overwrite replaces.
    expect((await tool(tools, 'canvas_export').run({ format: 'html', id: 'home' })).text).toBe(
      'Exported 1 file:\n- .canvas4agents/exports/home-2.html',
    )
    expect(
      (await tool(tools, 'canvas_export').run({ format: 'html', id: 'home', overwrite: true }))
        .text,
    ).toBe('Exported 1 file:\n- .canvas4agents/exports/home.html')
  })

  it('checks its input and keeps files inside the project', async () => {
    const { tools, written } = setup()
    const run = (input: Record<string, unknown>) => tool(tools, 'canvas_export').run(input)
    await expect(run({ format: 'jpg' })).rejects.toThrow('is not one of "png", "svg"')
    await expect(run({ format: 'png', scale: 3 })).rejects.toThrow('The scale 3 is not 1 or 2')
    await expect(run({ format: 'html', path: '../elsewhere' })).rejects.toThrow(
      'goes out of the project',
    )
    await expect(run({ format: 'html', nodeId: '0' })).rejects.toThrow('pass its artboard as `id`')
    await expect(run({ format: 'html', id: 'home', artboards: ['pricing'] })).rejects.toThrow(
      'not both',
    )
    await expect(run({ format: 'html', id: 'home', nodeId: 'main > p' })).rejects.toThrow(
      'is not an element id',
    )
    await expect(run({ format: 'html', id: 'nope' })).rejects.toThrow('No artboard "nope"')
    expect(written.size).toBe(0)
    expect(parseExportInput({ format: 'png' })).toEqual({
      format: 'png',
      scale: 2,
      transparent: false,
      combine: true,
      folder: '.canvas4agents/exports',
      overwrite: false,
    })
    expect(parseExportInput({ format: 'png', overwrite: true }).overwrite).toBe(true)
  })

  it('saves where the person asked: a folder or a file outside the project', async () => {
    const { tools, written, outside } = setup({ live: 'export' })
    const run = (input: Record<string, unknown>) => tool(tools, 'canvas_export').run(input)
    expect((await run({ format: 'html', id: 'home', path: '~/Desktop' })).text).toBe(
      'Exported 1 file:\n- /Users/ana/Desktop/home.html',
    )
    // In a folder, a name taken is numbered by the writer; overwrite is passed on.
    expect(outside.get('~/Desktop/home.html')?.options).toEqual({
      overwrite: false,
      numbered: true,
    })
    await run({ format: 'png', id: 'home', path: '/tmp/out/hero.png', overwrite: true })
    expect(outside.get('/tmp/out/hero.png')?.options).toEqual({ overwrite: true })
    // A combined PDF is one file.
    await run({ format: 'pdf', path: '/tmp/out/site.pdf' })
    expect(outside.has('/tmp/out/site.pdf')).toBe(true)
    await expect(run({ format: 'png', path: '/tmp/out/all.png' })).rejects.toThrow(
      'names one file, but this export makes 2',
    )
    await expect(run({ format: 'png', id: 'home', path: '~/Desktop/home.jpg' })).rejects.toThrow(
      'which canvas_export does not write',
    )
    await expect(run({ format: 'png', id: 'home', path: '~/Desktop/home.svg' })).rejects.toThrow(
      'ends in .svg, but the format is png',
    )
    await expect(run({ format: 'html', id: 'home', path: '/nowhere' })).rejects.toThrow(
      'does not exist',
    )
    await expect(run({ format: 'html', id: 'home', path: '~/Desktop/../x' })).rejects.toThrow(
      'has ".."',
    )
    expect(written.size).toBe(0)
  })

  it('keeps exports in the project where the server writes only there', async () => {
    const { project } = memoryProject({ Main: [{ id: 'home', name: 'Home', html: '<p>x</p>' }] })
    const tools = createCanvasTools({
      project: { ...project, writeFile: async (path) => path },
    })
    await expect(
      tool(tools, 'canvas_export').run({ format: 'html', path: '~/Desktop' }),
    ).rejects.toThrow('this server writes exports only there')
  })

  it('needs the editor for images, and says where to open it', async () => {
    const { tools } = setup()
    await expect(tool(tools, 'canvas_export').run({ format: 'png' })).rejects.toThrow(
      'The Studio is not connected. Ask the user to open it (http://127.0.0.1:5000/)',
    )
    const old = setup({ live: 'old' })
    await expect(tool(old.tools, 'canvas_export').run({ format: 'svg' })).rejects.toThrow(
      'The Studio cannot export files',
    )
  })

  it('writes what the editor draws: PNG and SVG per artboard, PDF in one file or one each', async () => {
    const { tools, written, requests } = setup({ live: 'export' })
    const png = await tool(tools, 'canvas_export').run({
      format: 'png',
      id: 'home',
      nodeId: '0.0',
      scale: 1,
      transparent: true,
    })
    expect(png.text).toBe('Exported 1 file:\n- .canvas4agents/exports/home-0-0.png (2x1 px)')
    expect(requests[0]).toEqual({
      id: 'main:home',
      format: 'png',
      scale: 1,
      nodeId: '0.0',
      transparent: true,
    })
    const svg = await tool(tools, 'canvas_export').run({
      format: 'svg',
      artboards: ['home', 'pricing'],
    })
    expect(svg.text).toContain('- .canvas4agents/exports/home.svg')
    expect(svg.text).toContain('missing from the image: https://img.test/a.png')
    expect(new TextDecoder().decode(written.get('.canvas4agents/exports/home.svg'))).toBe('<svg/>')

    const pdf = await tool(tools, 'canvas_export').run({ format: 'pdf' })
    expect(pdf.text).toContain('- .canvas4agents/exports/main.pdf (2 artboards)')
    const combined = new TextDecoder().decode(written.get('.canvas4agents/exports/main.pdf'))
    expect(combined).toMatch(/\/Count 2/)
    expect(combined).toContain('/MediaBox [0 0 960 480]')
    const each = await tool(tools, 'canvas_export').run({ format: 'pdf', combine: false })
    expect(each.text).toContain('- .canvas4agents/exports/home.pdf (1280x640 px)')
    expect(each.text).toContain('- .canvas4agents/exports/pricing.pdf')
  })
})
