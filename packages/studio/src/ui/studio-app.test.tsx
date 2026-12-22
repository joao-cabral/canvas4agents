import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { StudioHostAdapter, StudioInMessage, StudioOutMessage } from '../api.js'
import { rememberDestination } from './export.js'
import { memoryStudioApi } from './memory-api.js'
import { StudioApp, WRONG_SERVER_HINT } from './studio-app.js'

// The Studio is what a person sees of a project: it must show the file asked for, follow a switch
// of file (and keep it in the address), let them keep one proposal with an undo right there, and
// tell the host what they chose so the agent continues from it.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const seed = () =>
  memoryStudioApi({
    projects: [
      {
        key: 'demo',
        name: 'Demo',
        files: [
          {
            name: 'Main',
            artboards: [
              { id: 'home', name: 'Home', html: '<h1>Home</h1>' },
              { id: 'about', name: 'About', html: '<h1>About</h1>' },
            ],
          },
          {
            name: 'Proposals',
            artboards: [
              { id: 'a', name: 'Proposal A', html: '<h1>A</h1>', group: 'Hero' },
              { id: 'b', name: 'Proposal B', html: '<h1>B</h1>', group: 'Hero' },
            ],
          },
        ],
      },
    ],
  })

const shown = () =>
  [...document.querySelectorAll<HTMLElement>('.c4a-artboard[data-artboard-id]')].map(
    (element) => element.dataset.artboardId,
  )

async function until(check: () => boolean, ms = 3000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for the Studio')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

const button = (text: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === text,
  )

describe('StudioApp', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    rememberDestination('choose')
    history.replaceState(null, '', '/')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test('shows the artboards of the file shown, and switches file', async () => {
    const api = seed()
    await act(async () => root.render(<StudioApp api={api} pollInterval={20} />))
    await until(() => shown().length === 2)
    expect(shown()).toEqual(['home', 'about'])

    const files = document.querySelector<HTMLButtonElement>('[data-noun="file"]')
    expect(files?.textContent).toContain('Main')
    await act(async () => files?.click())
    const item = [...document.querySelectorAll<HTMLElement>('.c4a-menu-item')].find((element) =>
      element.textContent?.includes('Proposals'),
    )
    await act(async () => item?.click())
    await until(() => shown().join() === 'a,b')
    expect(new URLSearchParams(location.search).get('file')).toBe('proposals')
    expect(new URLSearchParams(location.search).get('canvas')).toBe('demo')
    // The backend remembers it as the file shown.
    expect((await api.state('demo')).projects[0]?.file.slug).toBe('proposals')
  })

  test('tells about a new version, opens what changed through the host, and is dismissed', async () => {
    const api = seed()
    const update = {
      current: '1.0.0',
      latest: '2.0.0',
      how: 'Run this, then restart your agent.',
      command: 'npm install -g x@latest',
      url: 'https://x.test/changelog',
    }
    const dismissed: string[] = []
    const opened: string[] = []
    const told = {
      ...api,
      state: async (...args: Parameters<typeof api.state>) => ({
        ...(await api.state(...args)),
        update,
      }),
      dismissUpdate: async (version: string) => void dismissed.push(version),
    }
    const host: StudioHostAdapter = {
      post: () => true,
      openLink: (url) => {
        opened.push(url)
        return true
      },
    }
    await act(async () => root.render(<StudioApp api={told} host={host} pollInterval={20} />))
    const notice = () => document.querySelector<HTMLElement>('.c4a-studio-update')
    await until(() => Boolean(notice()))
    expect(notice()?.textContent).toContain('canvas4agents 2.0.0 is available')
    expect(notice()?.textContent).toContain(update.command)
    await act(async () => notice()?.querySelector('a')?.click())
    expect(opened).toEqual([update.url])
    await act(async () => button('Dismiss', notice() ?? document)?.click())
    expect(dismissed).toEqual(['2.0.0'])
    // Still in the state, as from a server that could not save it: hidden in this page anyway.
    expect(notice()).toBeNull()
  })

  test('locked on a project the server does not serve, says another server answered', async () => {
    // A View of one connector whose calls reached another canvas4agents server (another project):
    // never that server's empty "Main".
    await act(async () =>
      root.render(<StudioApp api={seed()} lockProject pollInterval={20} project="0123456789ab" />),
    )
    const hint = () => document.querySelector('.c4a-studio-hint')?.textContent ?? ''
    await until(() => hint().length > 0)
    expect(hint()).toBe(WRONG_SERVER_HINT)
    expect(shown()).toEqual([])
  })

  test('keeps a proposal, tells the host, and undoes from the status line', async () => {
    const api = seed()
    const posted: StudioOutMessage[] = []
    const host: StudioHostAdapter = {
      post: (message) => {
        posted.push(message)
        return true
      },
    }
    await act(async () =>
      root.render(
        <StudioApp api={api} file="proposals" host={host} pollInterval={20} project="demo" />,
      ),
    )
    await until(() => shown().length === 2)
    expect(posted[0]).toEqual({ type: 'hello', project: 'demo', file: 'proposals' })

    const keep = document.querySelector<HTMLButtonElement>(
      '.c4a-artboard[data-artboard-id="b"] [data-keep]',
    )
    await act(async () => keep?.click())
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')
    expect(dialog?.textContent).toContain('Keep Proposal B of Hero?')
    await act(async () => button('Keep this', dialog ?? document)?.click())
    await until(() => shown().join() === 'b')

    const status = () => document.querySelector('.c4a-studio-status')?.textContent ?? ''
    await until(() => status().includes('Kept Proposal B'))
    expect(status()).toContain('deleted 1 other')
    const choice = posted.find((message) => message.type === 'choice') as
      | Record<string, unknown>
      | undefined
    expect(choice).toMatchObject({
      type: 'choice',
      project: 'demo',
      artboard: 'proposals:b',
      name: 'Proposal B',
      file: 'Proposals',
      group: 'Hero',
      removed: ['Proposal A'],
      note: { title: 'Kept Proposal B' },
    })
    expect(String((choice?.note as { text?: string } | undefined)?.text)).toContain(
      'Continue from this one',
    )

    await act(async () => button('Undo')?.click())
    await until(() => shown().join() === 'a,b')
    await until(() => status().includes('Restored 1 proposal'))
  })

  test('exports from the Export menu through the host, and opens it with ⇧⌘E', async () => {
    const saved: { name: string; blob: Blob }[] = []
    const host: StudioHostAdapter = {
      post: () => true,
      download: (name, blob) => {
        saved.push({ name, blob })
      },
    }
    await act(async () => root.render(<StudioApp api={seed()} host={host} pollInterval={20} />))
    await until(() => shown().length === 2)
    const trigger = () =>
      document.querySelector<HTMLButtonElement>('.c4a-studio-pill-right [aria-label="Export"]')
    const menu = () => document.querySelector<HTMLElement>('.c4a-studio-export-menu')
    const status = () => document.querySelector('.c4a-studio-status')?.textContent ?? ''
    const item = (text: string) =>
      [...(menu()?.querySelectorAll<HTMLButtonElement>('.c4a-menu-item') ?? [])].find((element) =>
        element.textContent?.startsWith(text),
      )

    await act(async () => trigger()?.click())
    // A format to pick, then the place: this artboard or the whole file (no selection yet).
    expect(menu()?.querySelectorAll('[role="menuitemradio"]')).toHaveLength(6)
    // No animation on this artboard: the formats that keep one are not offered.
    expect(item('GIF')).toBeUndefined()
    expect(item('PNG 2x')?.getAttribute('aria-checked')).toBe('true')
    expect(item('Selected element')).toBeUndefined()
    await act(async () => item('HTML')?.click())
    expect(item('HTML')?.getAttribute('aria-checked')).toBe('true')
    await act(async () => item('This artboard (Home)')?.click())
    await until(() => saved.length === 1)
    expect(saved[0]?.name).toBe('home.html')
    expect(await saved[0]?.blob.text()).toBe('<h1>Home</h1>')
    expect(menu()).toBeNull()

    // ⇧⌘E on the canvas opens it again, with the format picked last.
    await act(async () => {
      document.querySelector('.c4a-canvas')?.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'E',
          code: 'KeyE',
          metaKey: true,
          shiftKey: true,
          bubbles: true,
        }),
      )
    })
    await until(() => Boolean(menu()))
    expect(item('HTML')?.getAttribute('aria-checked')).toBe('true')
    await act(async () => item('All artboards of the file (2)')?.click())
    await until(() => saved.length === 2)
    // Several HTML files go in one ZIP.
    expect(saved[1]?.name).toBe('main-html.zip')
    expect(saved[1]?.blob.type).toBe('application/zip')
    const zip = new Uint8Array(await (saved[1] as { blob: Blob }).blob.arrayBuffer())
    const listed = new TextDecoder().decode(zip)
    expect(listed).toContain('home.html')
    expect(listed).toContain('about.html')
    await until(() => status().includes('Exported main-html.zip'))
  })

  test('another export can be asked for while the first is still being saved', async () => {
    const saved: string[] = []
    let release = () => {}
    const host: StudioHostAdapter = {
      post: () => true,
      download: (name) => {
        saved.push(name)
        // The first one's save dialog stays open.
        if (saved.length === 1) return new Promise<void>((resolve) => (release = resolve))
      },
    }
    await act(async () => root.render(<StudioApp api={seed()} host={host} pollInterval={20} />))
    await until(() => shown().length === 2)
    const { open, item } = exportMenuOf()
    const status = () => document.querySelector('.c4a-studio-status')?.textContent ?? ''
    await open()
    await act(async () => item('HTML')?.click())
    await act(async () => item('This artboard (Home)')?.click())
    await until(() => saved.length === 1)

    await open()
    expect(item('This artboard (Home)')?.disabled).toBe(false)
    await act(async () => item('Component code')?.click())
    await act(async () => item('This artboard (Home)')?.click())
    await until(() => saved.length === 2)
    expect(saved).toEqual(['home.html', 'home-component.html'])
    await until(() => status().includes('home-component.html'))
    await act(async () => release())
    await until(() => status().includes('Exported home.html'))
  })

  const exportMenuOf = () => {
    const menu = () => document.querySelector<HTMLElement>('.c4a-studio-export-menu')
    return {
      menu,
      open: () =>
        act(async () =>
          document
            .querySelector<HTMLButtonElement>('.c4a-studio-pill-right [aria-label="Export"]')
            ?.click(),
        ),
      item: (text: string) =>
        [...(menu()?.querySelectorAll<HTMLButtonElement>('.c4a-menu-item') ?? [])].find((element) =>
          element.textContent?.startsWith(text),
        ),
      recent: () =>
        [...(menu()?.querySelectorAll<HTMLElement>('.c4a-studio-export-recent li') ?? [])].map(
          (row) => ({
            name: row.querySelector('.c4a-studio-export-name')?.textContent,
            actions: [...row.querySelectorAll('button')].map((action) => action.textContent),
          }),
        ),
      action: (name: string, label: 'Open' | 'Reveal') =>
        menu()?.querySelector<HTMLButtonElement>(`button[aria-label^="${label} ${name}"]`) ??
        undefined,
      status: () => document.querySelector('.c4a-studio-status')?.textContent ?? '',
    }
  }

  test('says where a host saved an export and lists it, with the host’s Open and Reveal', async () => {
    const answers: unknown[] = [
      { name: 'home-2.html', path: '.canvas4agents/exports/home-2.html' },
      Promise.resolve({ label: 'Saved about.html in Downloads' }),
    ]
    const opened: unknown[] = []
    const host: StudioHostAdapter = {
      post: () => true,
      download: () => answers.shift(),
      openExport: (item) => {
        opened.push(['open', item])
      },
    }
    await act(async () => root.render(<StudioApp api={seed()} host={host} pollInterval={20} />))
    await until(() => shown().length === 2)
    const ui = exportMenuOf()
    await ui.open()
    // Nothing exported yet: no list.
    expect(ui.recent()).toEqual([])
    await act(async () => ui.item('HTML')?.click())
    await act(async () => ui.item('This artboard')?.click())
    await until(() => ui.status().includes('Exported home-2.html in .canvas4agents/exports'))

    await ui.open()
    await act(async () => ui.item('All artboards')?.click())
    await until(() => ui.status().includes('Saved about.html in Downloads'))

    await ui.open()
    // Newest first; Open only: this host cannot reveal.
    expect(ui.recent()).toEqual([
      { name: 'main-html.zip', actions: ['Open'] },
      { name: 'home-2.html', actions: ['Open'] },
    ])
    await act(async () => ui.action('home-2.html', 'Open')?.click())
    expect(opened).toEqual([
      [
        'open',
        expect.objectContaining({
          project: 'demo',
          name: 'home-2.html',
          path: '.canvas4agents/exports/home-2.html',
          format: 'html',
        }),
      ],
    ])
    expect(ui.menu()).toBeNull()
  })

  test('without a host download, saves in the project through the server and lists its exports', async () => {
    const base = seed()
    const calls: string[] = []
    let canOpen = false
    const folder = [
      {
        name: 'agent.png',
        path: '.canvas4agents/exports/agent.png',
        format: 'png',
        time: Date.now() - 5 * 60_000,
      },
    ]
    const api = {
      ...base,
      exports: async (project: string) => {
        calls.push(`list ${project}`)
        return { exports: [...folder], open: canOpen }
      },
      saveExport: async (project: string, name: string, blob: Blob) => {
        calls.push(`save ${project} ${name} ${await blob.text()}`)
        const saved = {
          name: 'home-2.html',
          path: '.canvas4agents/exports/home-2.html',
          format: 'html',
          time: Date.now(),
        }
        folder.unshift(saved)
        return saved
      },
      openExport: async (project: string, path: string) => {
        calls.push(`open ${project} ${path}`)
      },
      revealExport: async (project: string, path: string) => {
        calls.push(`reveal ${project} ${path}`)
      },
    }
    await act(async () => root.render(<StudioApp api={api} pollInterval={20} />))
    await until(() => shown().length === 2)
    const ui = exportMenuOf()
    await ui.open()
    await until(() => ui.recent().length === 1)
    // The server cannot open files here: listed, no actions.
    expect(ui.recent()).toEqual([{ name: 'agent.png', actions: [] }])
    expect(ui.menu()?.textContent).toContain('PNG · 5 min ago')
    // Save as… by default; the project's folder is the other choice, remembered.
    expect(ui.item('Save as…')?.getAttribute('aria-checked')).toBe('true')
    await act(async () => ui.item('In the project')?.click())
    expect(ui.item('In the project')?.getAttribute('aria-checked')).toBe('true')
    await act(async () => ui.item('HTML')?.click())
    await act(async () => ui.item('This artboard')?.click())
    await until(() => ui.status().includes('Exported home-2.html in .canvas4agents/exports'))
    expect(calls).toContain('save demo home.html <h1>Home</h1>')

    canOpen = true
    await ui.open()
    await until(() => ui.recent()[0]?.actions.length === 2)
    expect(ui.recent()).toEqual([
      { name: 'home-2.html', actions: ['Open', 'Reveal'] },
      { name: 'agent.png', actions: ['Open', 'Reveal'] },
    ])
    await act(async () => ui.action('agent.png', 'Reveal')?.click())
    await until(() => calls.includes('reveal demo .canvas4agents/exports/agent.png'))
  })

  test('Save as… in its own tab: the browser’s save dialog, else a download', async () => {
    const picked: { suggestedName?: string }[] = []
    const written: string[] = []
    const win = window as { showSaveFilePicker?: unknown }
    win.showSaveFilePicker = async (options: { suggestedName?: string }) => {
      picked.push(options)
      return {
        name: 'landing.html',
        createWritable: async () => ({
          write: async (data: Blob) => void written.push(await data.text()),
          close: async () => {},
        }),
      }
    }
    const saveExport = async () => {
      throw new Error('must not save in the project')
    }
    try {
      await act(async () =>
        root.render(<StudioApp api={{ ...seed(), saveExport }} pollInterval={20} />),
      )
      await until(() => shown().length === 2)
      const ui = exportMenuOf()
      await ui.open()
      await act(async () => ui.item('HTML')?.click())
      await act(async () => ui.item('This artboard')?.click())
      await until(() => ui.status().includes('Saved landing.html'))
      expect(picked[0]?.suggestedName).toBe('home.html')
      expect(written).toEqual(['<h1>Home</h1>'])
    } finally {
      delete win.showSaveFilePicker
    }
  })

  test('Save as… in a host without downloads: the server’s dialog, then Show in Finder', async () => {
    const calls: string[] = []
    const api = {
      ...seed(),
      saveExport: async () => {
        throw new Error('must not save in the project')
      },
      saveExportAs: async (project: string, name: string) => {
        calls.push(`save-as ${project} ${name}`)
        return calls.length === 1
          ? {
              status: 'saved' as const,
              export: {
                name: 'hero.html',
                path: '/Users/ana/Desktop/hero.html',
                format: 'html',
                time: Date.now(),
              },
              open: true,
            }
          : { status: 'canceled' as const }
      },
      revealExport: async (project: string, path: string) => {
        calls.push(`reveal ${project} ${path}`)
      },
      openExport: async (project: string, path: string) => {
        calls.push(`open ${project} ${path}`)
      },
    }
    const host: StudioHostAdapter = { post: () => true }
    await act(async () => root.render(<StudioApp api={api} host={host} pollInterval={20} />))
    await until(() => shown().length === 2)
    const ui = exportMenuOf()
    await ui.open()
    await act(async () => ui.item('HTML')?.click())
    await act(async () => ui.item('This artboard')?.click())
    await until(() => ui.status().includes('Saved hero.html in Desktop'))
    const reveal = [...document.querySelectorAll<HTMLButtonElement>('.c4a-studio-status-action')]
    expect(reveal.map((action) => action.textContent)).toEqual([
      expect.stringMatching(/^Show in /),
      'Open',
    ])
    await act(async () => reveal[0]?.click())
    await until(() => calls.includes('reveal demo /Users/ana/Desktop/hero.html'))

    // The list keeps the real path; a canceled dialog writes nothing and says so.
    await ui.open()
    expect(ui.recent()[0]).toEqual({ name: 'hero.html', actions: ['Open', 'Reveal'] })
    await act(async () => ui.item('This artboard')?.click())
    await until(() => ui.status().includes('Canceled: home.html was not saved'))
    expect(calls.filter((call) => call.startsWith('save-as'))).toHaveLength(2)
  })

  test("shows the agent's reply written on the server, and keeps it when the page saves", async () => {
    const comment = {
      id: 'c1',
      artboardId: 'home',
      path: '0',
      target: { tag: 'h1', text: 'Home', label: 'Heading' },
      rect: { x: 0, y: 0, width: 100, height: 40 },
      body: 'Make it bigger',
      authorName: 'You',
      createdAt: new Date().toISOString(),
      sentToAssistant: true,
      resolvedAt: null,
    }
    const api = memoryStudioApi({
      projects: [
        {
          key: 'demo',
          name: 'Demo',
          files: [
            {
              name: 'Main',
              artboards: [{ id: 'home', name: 'Home', html: '<h1>Home</h1>' }],
              comments: [comment],
            },
          ],
        },
      ],
    })
    await act(async () => root.render(<StudioApp api={api} pollInterval={20} />))
    await until(() => shown().length === 1)
    const options = document.querySelector<HTMLButtonElement>('[aria-label="Comment options"]')
    act(() => options?.click())
    const all = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find((item) =>
      item.textContent?.includes('All comments'),
    )
    act(() => all?.click())
    await until(() => Boolean(document.querySelector('.c4a-comment-item')))
    expect(document.querySelector('.c4a-comment-item')?.textContent).not.toContain('1 reply')

    // The agent replies on disk (canvas_reply_comment with no live editor).
    const reply = {
      id: 'r1',
      author: 'assistant',
      authorName: null,
      body: 'Done: 64px.',
      createdAt: new Date().toISOString(),
    }
    const fileKey = (await api.state('demo')).projects[0]?.file.key ?? ''
    await api.saveComments(fileKey, [{ ...comment, replies: [reply] }])
    await until(() =>
      Boolean(document.querySelector('.c4a-comment-item')?.textContent?.includes('1 reply')),
    )
    // Read, not saved back over a newer list.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 700))
    })
    const saved = (await api.comments(fileKey)) as { replies?: unknown[] }[]
    expect(saved[0]?.replies).toHaveLength(1)
  })

  describe('locked on one project', () => {
    // A host whose panel belongs to one folder: the page must stay there, whatever the address or
    // the host says, and never ask for the other projects.
    const twoProjects = () => {
      const api = memoryStudioApi({
        projects: [
          {
            key: 'site',
            name: 'Site',
            files: [
              { name: 'Main', artboards: [{ id: 'home', name: 'Home', html: '<h1>Home</h1>' }] },
              {
                name: 'Flows',
                artboards: [
                  { id: 'login', name: 'Login', html: '<h1>Login</h1>' },
                  { id: 'signup', name: 'Signup', html: '<h1>Signup</h1>' },
                ],
              },
            ],
          },
          {
            key: 'other',
            name: 'Other',
            files: [
              { name: 'Main', artboards: [{ id: 'secret', name: 'Secret', html: '<h1>S</h1>' }] },
            ],
          },
        ],
      })
      const asked: { project: string | null | undefined; only: boolean | undefined }[] = []
      const state = api.state.bind(api)
      api.state = (project, file, options) => {
        asked.push({ project, only: options?.only })
        return state(project, file, options)
      }
      return { api, asked }
    }
    const projectSwitcher = () => document.querySelector('[data-noun="project"]')

    test('lists the other projects when not locked', async () => {
      const { api } = twoProjects()
      await act(async () => root.render(<StudioApp api={api} pollInterval={20} project="site" />))
      await until(() => shown().join() === 'home')
      expect(projectSwitcher()).not.toBeNull()
    })

    test('hides the project switcher and asks for its project only', async () => {
      const { api, asked } = twoProjects()
      history.replaceState(null, '', '/?canvas=site')
      await act(async () => root.render(<StudioApp api={api} lockProject pollInterval={20} />))
      await until(() => shown().join() === 'home')
      expect(projectSwitcher()).toBeNull()
      expect(document.body.textContent).not.toContain('Other')
      expect(asked.length).toBeGreaterThan(0)
      expect(asked.every((call) => call.project === 'site' && call.only === true)).toBe(true)
    })

    test('ignores another project from the address or the host, and still switches files', async () => {
      const { api, asked } = twoProjects()
      const listeners = new Set<(message: StudioInMessage) => void>()
      const send = (message: StudioInMessage) => {
        for (const listener of listeners) listener(message)
      }
      const host: StudioHostAdapter = {
        post: () => true,
        onMessage: (listener) => {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      }
      await act(async () =>
        root.render(
          <StudioApp api={api} host={host} lockProject pollInterval={20} project="site" />,
        ),
      )
      await until(() => shown().join() === 'home')

      // The address changes (a back button, a link): the Studio stays.
      await act(async () => {
        history.pushState(null, '', '/?canvas=other&file=main')
        window.dispatchEvent(new PopStateEvent('popstate'))
        await new Promise((resolve) => setTimeout(resolve, 60))
      })
      // The host asks for another project: ignored; for a file of this one: followed.
      await act(async () => {
        send({ type: 'canvas', project: 'other' })
        await new Promise((resolve) => setTimeout(resolve, 60))
      })
      expect(shown().join()).toBe('home')
      await act(async () => send({ type: 'canvas', project: 'site', file: 'flows' }))
      await until(() => shown().join() === 'login,signup')

      // The file switcher still works.
      await act(async () =>
        document.querySelector<HTMLButtonElement>('[data-noun="file"]')?.click(),
      )
      const main = [...document.querySelectorAll<HTMLElement>('.c4a-menu-item')].find((element) =>
        element.textContent?.includes('Main'),
      )
      await act(async () => main?.click())
      await until(() => shown().join() === 'home')
      expect(asked.every((call) => call.project === 'site' && call.only === true)).toBe(true)
      expect(new URLSearchParams(location.search).get('canvas')).toBe('site')
    })

    test('stays on the first project the state lists when none is given', async () => {
      const { api, asked } = twoProjects()
      await act(async () => root.render(<StudioApp api={api} lockProject pollInterval={20} />))
      await until(() => shown().join() === 'home')
      await until(() => asked.some((call) => call.project === 'site'))
      expect(projectSwitcher()).toBeNull()
      expect(asked[0]).toEqual({ project: null, only: true })
    })
  })

  test('has no Chat actions without a host', async () => {
    await act(async () => root.render(<StudioApp api={seed()} pollInterval={20} />))
    await until(() => shown().length === 2)
    expect(button('Chat')).toBeUndefined()
    expect(button('Design')).toBeUndefined()
    expect(document.querySelector('[aria-label="More actions"]')).not.toBeNull()
  })

  test('Chat sends the artboard at once to a host that adds it to the person’s message', async () => {
    const posted: StudioOutMessage[] = []
    const host: StudioHostAdapter = {
      post: (message) => {
        posted.push(message)
        return true
      },
    }
    await act(async () => root.render(<StudioApp api={seed()} host={host} pollInterval={20} />))
    await until(() => shown().length === 2)
    await act(async () => button('Chat')?.click())
    expect(document.querySelector('.c4a-prompt')).toBeNull()
    const note = posted.find((message) => message.type === 'artboard')
    expect(note).toMatchObject({ type: 'artboard', name: 'Home' })
    expect(note).not.toHaveProperty('instruction')
  })

  test('shows the design-check findings and sends a fix or a design pass to the host', async () => {
    const api = memoryStudioApi({
      projects: [
        {
          key: 'demo',
          name: 'Demo',
          files: [
            {
              name: 'Main',
              artboards: [
                {
                  id: 'home',
                  name: 'Home',
                  html: '<h1>Home</h1><p>Small</p>',
                  findings: [
                    {
                      rule: 'tiny-text',
                      severity: 'error',
                      message: 'Text under 12px',
                      nodeId: '1',
                    },
                    {
                      rule: 'low-contrast',
                      severity: 'warning',
                      message: 'Hard to read',
                      nodeId: '0',
                      approximate: true,
                    },
                    {
                      rule: 'overused-font',
                      severity: 'info',
                      message: 'Overused font: Primary font: inter',
                      scope: 'artboard',
                    },
                  ],
                },
                { id: 'about', name: 'About', html: '<h1>About</h1>' },
              ],
            },
          ],
        },
      ],
    })
    const posted: StudioOutMessage[] = []
    const host: StudioHostAdapter = {
      post: (message) => {
        posted.push(message)
        return true
      },
    }
    await act(async () => root.render(<StudioApp api={api} host={host} pollInterval={20} />))
    await until(() => shown().length === 2)
    const badge = () =>
      document.querySelector<HTMLButtonElement>(
        '.c4a-artboard[data-artboard-id="home"] .c4a-studio-findings',
      )
    await until(() => Boolean(badge()))
    expect(badge()?.textContent).toBe('3')
    expect(badge()?.dataset.severity).toBe('error')
    expect(
      document.querySelector('.c4a-artboard[data-artboard-id="about"] .c4a-studio-findings'),
    ).toBeNull()

    await act(async () => badge()?.click())
    const list = document.querySelector<HTMLElement>('.c4a-studio-findings-list')
    expect(list?.textContent).toContain('Text under 12px')
    expect(list?.textContent).toContain('error · tiny-text')
    expect(list?.textContent).not.toContain('tiny-text · near')
    expect(list?.textContent).toContain('warning · low-contrast · near')
    expect(list?.textContent).toContain('info · overused-font · whole artboard')
    const whole = [...(list?.querySelectorAll<HTMLButtonElement>('.c4a-studio-finding') ?? [])].at(
      -1,
    )
    expect(whole?.disabled).toBe(true)
    await act(async () => button('Ask the agent to fix them', list ?? document)?.click())
    expect(posted.find((message) => message.type === 'design')).toMatchObject({
      type: 'design',
      command: 'fix',
      project: 'demo',
      artboard: 'main:home',
      name: 'Home',
      findings: [
        expect.objectContaining({ rule: 'tiny-text', file: 'main', artboard: 'home' }),
        expect.objectContaining({ rule: 'low-contrast', approximate: true }),
        expect.objectContaining({ rule: 'overused-font', scope: 'artboard' }),
      ],
      lines: [
        '- error tiny-text: Text under 12px (element 1)',
        '- warning low-contrast: Hard to read (around element 0)',
        '- info overused-font: Overused font: Primary font: inter (whole artboard)',
      ],
    })

    const design = document.querySelector<HTMLButtonElement>(
      '.c4a-artboard[data-artboard-id="about"] [aria-haspopup="menu"]',
    )
    expect(design?.textContent).toBe('Design')
    await act(async () => design?.click())
    const polish = [...document.querySelectorAll<HTMLElement>('.c4a-menu-item')].find((element) =>
      element.textContent?.includes('Polish'),
    )
    await act(async () => polish?.click())
    expect(posted.filter((message) => message.type === 'design').at(-1)).toMatchObject({
      command: 'polish',
      artboard: 'main:about',
    })
  })
})
