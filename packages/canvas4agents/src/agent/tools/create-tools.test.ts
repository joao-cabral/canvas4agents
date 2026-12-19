import { describe, expect, it } from 'vitest'
import { createMemoryStore, type MemoryStore } from '../store.js'
import { type CanvasTool, createCanvasTools, type ToolActivity } from './create-tools.js'
import { toolDescriptions } from './descriptions.js'
import { storeProject, type ToolArtboard, type ToolFile, type ToolProject } from './project.js'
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
    expect(tools.map((entry) => entry.name)).not.toContain('canvas_capture')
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
    const { project } = memoryProject({ Main: [] })
    const tools = createCanvasTools({ project })
    const created = await tool(tools, 'canvas_create').run({
      artboards: [{ name: 'Hero', html: '<h1>Hi</h1>' }],
    })
    expect(created.text).not.toContain('share this link')
    expect(parse((await tool(tools, 'canvas_list').run({})).text).editorUrl).toBeUndefined()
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
})
