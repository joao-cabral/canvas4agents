// @vitest-environment node
/// <reference types="node" />
import { type ChildProcess, execFileSync, fork } from 'node:child_process'
import { once } from 'node:events'
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { withLock } from './lock.js'
import { CanvasMoveError, PROJECT_RECORD } from './place.js'
import { openProject, type Project, Workspace } from './project.js'
import { toolProject } from './tool-project.js'

// Where a project's canvas is, with real Git worktrees: a person must find what they made from
// any session and worktree, whoever deleted which folder, and moving it must never lose any.

const root = await realpath(await mkdtemp(path.join(tmpdir(), 'c4a place-')))
afterAll(() => rm(root, { recursive: true, force: true }))

let dir: string
let home: string
beforeEach(async () => {
  dir = await mkdtemp(path.join(root, 't-'))
  home = path.join(dir, 'home')
  process.env.CANVAS4AGENTS_HOME = home
})

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@t.t', '-c', 'protocol.file.allow=always', ...args],
    {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    },
  )

async function repository(name = 'My Site'): Promise<string> {
  const folder = path.join(dir, name)
  await mkdir(folder, { recursive: true })
  git(folder, 'init', '-q', '-b', 'main')
  await writeFile(path.join(folder, 'readme.md'), 'x')
  git(folder, 'add', '.')
  git(folder, 'commit', '-qm', 'first')
  return folder
}

function worktree(repo: string, name: string): string {
  const folder = path.join(dir, name)
  git(repo, 'worktree', 'add', '-q', folder, '-b', name)
  return folder
}

async function draw(project: Project, name = 'Home', html = `<h1>${name}</h1>`) {
  const [made] = await (project.files()[0] as NonNullable<ReturnType<Project['file']>>).create([
    { name, html },
  ])
  return made?.id as string
}

async function names(directory: string, options = {}) {
  const project = await openProject(directory, options)
  const main = project.files()[0]
  await main?.sync(0)
  return main?.list().map((artboard) => artboard.name)
}

const inside = (project: Project, folder = home) =>
  project.root.startsWith(path.join(folder, 'projects') + path.sep)

/** A canvas in the project, as earlier versions made it. */
async function inProject(folder: string, name = 'Old') {
  const project = await openProject(folder, { folder: '.canvas4agents' })
  await draw(project, name)
  return project
}

describe('where the canvas is', () => {
  it('is out of the project for a new one, private, and says which project it is of', async () => {
    const repo = await repository()
    const project = await openProject(repo)
    expect(project.place).toMatchObject({
      kind: 'computer',
      other: path.join(repo, '.canvas4agents'),
    })
    expect(path.basename(project.root)).toMatch(/^my-site-[0-9a-f]{12}$/)
    // Looking leaves nothing behind.
    await expect(stat(home)).rejects.toThrow()

    await draw(project)
    await project.createFile('Landing')
    expect(git(repo, 'status', '--porcelain')).toBe('')
    const record = JSON.parse(await readFile(path.join(project.root, PROJECT_RECORD), 'utf8'))
    expect(record).toEqual({ version: 1, path: repo })
    const main = project.files()[0]?.root as string
    for (const folder of [home, path.dirname(project.root), project.root, main]) {
      expect((await stat(folder)).mode & 0o777).toBe(0o700)
    }
    // The agent is told the real folder.
    expect((await toolProject(project).defaultFile()).location).toContain(project.root)
  })

  it('is one for all the worktrees of a clone, and stays when one is deleted', async () => {
    const repo = await repository()
    const one = worktree(repo, 'one')
    const two = worktree(repo, 'two')
    const first = await openProject(one)
    await draw(first, 'From one')
    expect(await names(two)).toEqual(['From one'])
    expect(await names(repo)).toEqual(['From one'])
    git(repo, 'worktree', 'remove', one)
    expect(await names(two)).toEqual(['From one'])
    // A session still open on the deleted worktree goes on with the same canvas.
    await draw(first, 'After')
    expect(await names(repo)).toEqual(['From one', 'After'])
    // Another clone is another project.
    const clone = path.join(dir, 'clone')
    git(dir, 'clone', '-q', repo, clone)
    expect(await names(clone)).toEqual([])
  })

  it('stays where a project has it already, whatever is on this computer', async () => {
    const repo = await repository()
    await draw(await openProject(repo), 'On the computer')
    await inProject(repo)
    expect(await names(repo)).toEqual(['Old'])
    // Also the single canvas of the first versions, not migrated yet.
    const older = await repository('older')
    await mkdir(path.join(older, '.canvas4agents'))
    await writeFile(path.join(older, '.canvas4agents', 'home.html'), 'x')
    expect(await names(older)).toEqual(['home'])
  })

  it('does not take exports or settings for a canvas', async () => {
    const repo = await repository()
    await mkdir(path.join(repo, '.canvas4agents/exports'), { recursive: true })
    await writeFile(path.join(repo, '.canvas4agents/exports/home.html'), 'x')
    await writeFile(path.join(repo, '.canvas4agents/settings.json'), '{}')
    expect(inside(await openProject(repo))).toBe(true)
  })

  it('is the main worktree’s from a linked one without a canvas of its own', async () => {
    const repo = await repository()
    await inProject(repo, 'Main')
    const one = worktree(repo, 'one')
    expect((await openProject(one)).root).toBe(path.join(repo, '.canvas4agents'))
    expect(await names(one)).toEqual(['Main'])
    await inProject(one, 'Own')
    expect(await names(one)).toEqual(['Own'])
  })

  it('is in the folder chosen, always, and does not move from there', async () => {
    const repo = await repository()
    await inProject(repo)
    const project = await openProject(repo, { folder: 'designs' })
    expect(project.root).toBe(path.join(repo, 'designs'))
    expect(project.place).toEqual({ kind: 'project', folder: project.root })
    await expect(project.move('computer')).rejects.toThrow(CanvasMoveError)
    const chosen = await openProject(await repository('b'), { folder: '.canvas4agents' })
    expect(chosen.place.kind).toBe('project')
    expect(new Workspace({ folder: 'designs' }).open(repo).root).toBe(project.root)
  })

  it('finds a canvas where a host kept it before', async () => {
    const repo = await repository()
    await draw(await openProject(repo, { folder: '.opencode/designs' }), 'Earlier')
    const options = { earlier: ['.opencode/designs'] }
    expect(await names(repo, options)).toEqual(['Earlier'])
    expect(await names(worktree(repo, 'one'), options)).toEqual(['Earlier'])
    const project = await openProject(repo, options)
    await project.move('computer')
    expect(await names(repo)).toEqual(['Earlier'])
  })

  it('is the same after a git init, here or in a folder around it', async () => {
    const folder = path.join(dir, 'work', 'site')
    await mkdir(folder, { recursive: true })
    const { root: before } = await openProject(folder)
    await draw(await openProject(folder))
    git(path.join(dir, 'work'), 'init', '-q')
    expect((await openProject(folder)).root).toBe(before)
    git(folder, 'init', '-q')
    expect((await openProject(folder)).root).toBe(before)
    expect(await names(folder)).toEqual(['Home'])
  })

  it('keeps the projects of one repository apart, each the same in every worktree', async () => {
    const repo = await repository()
    const app = path.join(repo, 'apps/web')
    const site = path.join(repo, 'apps/site')
    for (const folder of [app, site]) {
      await mkdir(folder, { recursive: true })
      await writeFile(path.join(folder, 'x'), 'x')
    }
    git(repo, 'add', '.')
    git(repo, 'commit', '-qm', 'apps')
    const one = worktree(repo, 'one')
    await draw(await openProject(app), 'Web')
    expect(await names(path.join(one, 'apps/web'))).toEqual(['Web'])
    for (const other of [site, repo, one]) expect(await names(other)).toEqual([])
    await inProject(site, 'Site')
    expect(await names(path.join(one, 'apps/site'))).toEqual(['Site'])
  })

  it('takes a submodule as a project of its own, the same in the worktrees around it', async () => {
    const library = await repository('library')
    const repo = await repository()
    git(repo, 'submodule', '--quiet', 'add', library, 'vendor/lib')
    git(repo, 'commit', '-qm', 'lib')
    const one = worktree(repo, 'one')
    git(one, 'submodule', '--quiet', 'update', '--init')
    await draw(await openProject(path.join(repo, 'vendor/lib')), 'Lib')
    expect(await names(path.join(one, 'vendor/lib'))).toEqual(['Lib'])
    expect(await names(repo)).toEqual([])
    // A worktree of the submodule itself.
    const linked = path.join(dir, 'lib-two')
    git(path.join(repo, 'vendor/lib'), 'worktree', 'add', '-q', linked, '-b', 'two')
    expect(await names(linked)).toEqual(['Lib'])
  })

  it('is one for the worktrees of a bare repository', async () => {
    const source = await repository()
    const bare = path.join(dir, 'shop', '.bare')
    git(dir, 'clone', '-q', '--bare', source, bare)
    git(bare, 'worktree', 'add', '-q', '../one', '-b', 'one')
    git(bare, 'worktree', 'add', '-q', '../two', '-b', 'two')
    const project = await openProject(path.join(dir, 'shop/one'))
    await draw(project)
    expect(path.basename(project.root)).toMatch(/^shop-/)
    expect(project.place).toMatchObject({
      other: path.join(dir, 'shop/one/.canvas4agents'),
      worktrees: 'this',
    })
    expect(await names(path.join(dir, 'shop/two'))).toEqual(['Home'])
  })

  it('follows links to the project, and survives a broken .git', async () => {
    const repo = await repository()
    await draw(await openProject(repo))
    await symlink(repo, path.join(dir, 'link'))
    expect(await names(path.join(dir, 'link'))).toEqual(['Home'])
    const odd = path.join(dir, 'odd')
    await mkdir(odd)
    for (const text of ['', 'gitdir: ', 'gitdir: /nowhere\n', '\0\0']) {
      await writeFile(path.join(odd, '.git'), text)
      expect(inside(await openProject(odd))).toBe(true)
    }
    expect(inside(await openProject(path.join(dir, 'not there yet')))).toBe(true)
  })
})

/** A canvas with all there is to lose. */
async function full(project: Project) {
  const main = project.files()[0]
  if (!main) throw new Error('no file')
  await main.create([{ name: 'Home', html: '<h1>é</h1>' }])
  await main.create(
    ['A', 'B', 'C'].map((name) => ({ name, html: name })),
    'Hero',
  )
  const kept = await main.keep('hero-b')
  if (!kept.ok) throw new Error(kept.error)
  await main.arrange([{ op: 'move', artboards: ['home'], row: 'Last' }])
  await main.saveComments([
    { id: 'mine', artboardId: 'home', body: 'Mine' },
    { id: 'theirs', artboardId: 'home', body: 'Theirs', review: { resolved: false } },
  ])
  await writeFile(path.join(main.root, 'logo.png'), new Uint8Array([0, 255, 1]))
  const landing = await project.createFile('Landing')
  await landing.create([{ name: 'One', html: '1' }])
  await project.setOpen('landing')
  return kept.trash
}

/** All that a person sees of a canvas. */
async function seen(directory: string) {
  const project = await openProject(directory)
  const files = []
  for (const file of project.files()) {
    const states = await file.state()
    files.push({
      name: file.fileName,
      artboards: states.map(({ editedBy: _, ...rest }) => rest),
      comments: await file.comments(),
      logo: await readFile(path.join(file.root, 'logo.png')).catch(() => null),
    })
  }
  return { files, open: project.open, trash: await project.trash.list() }
}

describe('moving the canvas', () => {
  it('takes everything into the project and back, and other sessions follow', async () => {
    const repo = await repository()
    const project = await openProject(repo)
    const other = await openProject(repo)
    const trash = await full(project)
    const before = await seen(repo)
    const [old] = project.files()
    const oldRoot = old?.root
    await old?.create([]) // the file object goes on after the move

    const place = await project.move('project')
    expect(place).toMatchObject({ kind: 'project', folder: path.join(repo, '.canvas4agents') })
    expect(await seen(repo)).toEqual(before)
    expect(old?.root).toBe(path.join(repo, '.canvas4agents/files/main'))
    expect(old?.formerRoots).toEqual([oldRoot])
    expect(await readdir(place.other as string)).toEqual([PROJECT_RECORD])
    // Git gets the canvas, not what only matters here, nor what others wrote through a link.
    git(repo, 'add', '.')
    const tracked = git(repo, 'ls-files', '.canvas4agents')
    expect(tracked).toContain('files/main/home.html')
    expect(tracked).toContain('files/main/comments.json')
    expect(tracked).not.toContain('.trash')
    expect(await readFile(path.join(old?.root ?? '', 'comments.json'), 'utf8')).not.toMatch(
      /Theirs/,
    )

    // Another session, open since before, writes in the new place.
    await other.files()[0]?.create([{ name: 'Late', html: 'late' }])
    expect(await names(repo)).toContain('Late')
    await other.files()[0]?.remove('late')

    await other.move('computer')
    expect(await seen(repo)).toEqual(before)
    expect(old?.fileName).toBe('Main')
    await expect(stat(path.join(repo, '.canvas4agents'))).rejects.toThrow()
    expect((await stat(path.join(other.root, 'files/main'))).mode & 0o777).toBe(0o700)
    expect(await other.files()[0]?.restore(trash)).toEqual(['hero-a', 'hero-c'])
    expect(await readdir(path.join(home, 'review-comments'))).toHaveLength(1)
  })

  it('leaves exports, settings and other files of the project where they are', async () => {
    const repo = await repository()
    await inProject(repo)
    const folder = path.join(repo, '.canvas4agents')
    await mkdir(path.join(folder, 'exports'))
    await writeFile(path.join(folder, 'exports/a.png'), 'x')
    await writeFile(path.join(folder, 'notes.txt'), 'x')
    const project = await openProject(repo)
    await project.move('computer')
    expect((await readdir(folder)).sort()).toEqual(['exports', 'notes.txt'])
    expect(await names(repo)).toEqual(['Old'])
  })

  it('from a linked worktree goes to the main one, and every worktree shows it', async () => {
    const repo = await repository()
    const one = worktree(repo, 'one')
    const two = worktree(repo, 'two')
    const project = await openProject(one)
    await draw(project)
    expect(project.place.worktrees).toBe('all')
    await project.move('project')
    expect(project.root).toBe(path.join(repo, '.canvas4agents'))
    expect(git(one, 'status', '--porcelain')).toBe('')
    git(repo, 'worktree', 'remove', one)
    for (const folder of [repo, two]) expect(await names(folder)).toEqual(['Home'])
  })

  it('refuses a place that has a canvas, or where another would show instead', async () => {
    const repo = await repository()
    await draw(await openProject(repo), 'Computer')
    const project = await inProject(repo, 'Project').then(() => openProject(repo))
    await expect(project.move('computer')).rejects.toThrow(/another canvas/)
    expect(await names(repo)).toEqual(['Project'])

    const b = await repository('b')
    await inProject(b, 'Main')
    const one = worktree(b, 'one')
    await inProject(one, 'Own')
    await expect((await openProject(one)).move('computer')).rejects.toThrow(/show instead/)
    expect(await names(one)).toEqual(['Own'])
  })

  it('refuses to follow a link out of the project', async () => {
    const outside = path.join(dir, 'outside')
    await mkdir(outside)
    for (const link of ['.canvas4agents', '.canvas4agents/files', '.canvas4agents/files/main']) {
      const repo = await repository(link.replaceAll('/', '-'))
      const project = await openProject(repo)
      await draw(project)
      await mkdir(path.dirname(path.join(repo, link)), { recursive: true })
      await symlink(outside, path.join(repo, link))
      await expect(project.move('project')).rejects.toThrow(/link/)
      expect(await readdir(outside)).toEqual([])
      expect(await names(repo)).toEqual(['Home'])
    }
  })

  it('keeps the choice for a canvas without artboards yet', async () => {
    const repo = await repository()
    await (await openProject(repo)).move('project')
    const project = await openProject(repo)
    expect(project.place.kind).toBe('project')
    await draw(project)
    expect(await names(repo)).toEqual(['Home'])
  })

  it.skipIf(process.getuid?.() === 0)(
    'stays whole where it was when it cannot be written',
    async () => {
      const repo = await repository()
      const project = await openProject(repo)
      await full(project)
      const before = await seen(repo)
      await chmod(repo, 0o500)
      await expect(project.move('project')).rejects.toThrow(/where it was/)
      await chmod(repo, 0o700)
      expect(await seen(repo)).toEqual(before)
      await project.move('project')
      expect(await seen(repo)).toEqual(before)
    },
  )

  it('undoes a copy cut short, and finishes a move that only had to clean up', async () => {
    for (const copied of [false, true]) {
      for (const to of ['project', 'computer'] as const) {
        const repo = await repository(`cut-${copied}-${to}`)
        const project = await openProject(repo)
        await full(project)
        if (to === 'computer') await project.move('project')
        const before = await seen(repo)
        const { folder: from, other } = project.place
        const target = other as string
        const base = to === 'project' ? from : target
        const record = JSON.parse(await readFile(path.join(base, PROJECT_RECORD), 'utf8'))
        await cp(path.join(from, 'files'), path.join(target, 'files'), {
          recursive: true,
          preserveTimestamps: true,
        })
        if (copied) {
          for (const name of ['files.json', '.trash']) {
            await cp(path.join(from, name), path.join(target, name), { recursive: true })
          }
          // The cleaning had started.
          await rm(path.join(from, 'files/main'), { recursive: true })
        } else {
          await rm(path.join(target, 'files/landing'), { recursive: true })
        }
        await writeFile(
          path.join(base, PROJECT_RECORD),
          JSON.stringify({ ...record, move: { from, to: target, copied } }),
        )
        const after = await openProject(repo)
        expect(after.root).toBe(copied ? target : from)
        const { files, ...rest } = await seen(repo)
        // The comments of links are keyed by the folder: this test did not copy them.
        const own = (list: typeof files) =>
          list.map((file) => ({
            ...file,
            comments: file.comments.filter((comment) => (comment as { id: string }).id === 'mine'),
          }))
        expect({ files: own(files), ...rest }).toEqual({ ...before, files: own(before.files) })
        const left = copied ? from : target
        expect(await readdir(left).catch(() => [])).toEqual(left === base ? [PROJECT_RECORD] : [])
        await after.move(after.place.kind === 'project' ? 'computer' : 'project')
        expect((await seen(repo)).files.map((file) => file.artboards.length)).toEqual([2, 1])
      }
    }
  })
})

describe('several processes', () => {
  let script: string
  const started: ChildProcess[] = []
  beforeAll(async () => {
    const source = (file: string) =>
      fileURLToPath(new URL(`../../canvas4agents/src/${file}`, import.meta.url))
    await build({
      configFile: false,
      logLevel: 'silent',
      resolve: {
        alias: [
          { find: 'canvas4agents/export', replacement: source('export/index.ts') },
          { find: 'canvas4agents/agent', replacement: source('agent/index.ts') },
          { find: /^canvas4agents$/, replacement: source('index.ts') },
        ],
      },
      ssr: { noExternal: true },
      build: {
        ssr: fileURLToPath(new URL('./index.ts', import.meta.url)),
        outDir: path.join(root, 'built'),
        rollupOptions: { output: { entryFileNames: 'workspace.mjs' } },
      },
    })
    script = path.join(root, 'built', 'child.mjs')
    await writeFile(
      script,
      `import { openProject } from './workspace.mjs'
const [directory, job, label] = process.argv.slice(2)
const project = await openProject(directory)
process.send('ready')
await new Promise((go) => process.once('message', go))
if (job === 'write') {
  const main = project.files()[0]
  for (let i = 0; i < 15; i++) {
    const [made] = await main.create([{ name: label + i, html: label + i }])
    await main.rename(made.id, label + i + '!')
    await main.updateComments((list) => [...list, { id: label + i, artboardId: made.id }])
    if (i % 5 === 0) await project.createFile('File ' + label + i)
  }
} else {
  for (;;) await project.move(project.place.kind === 'project' ? 'computer' : 'project')
}
process.exit(0)
`,
    )
  }, 60_000)
  afterAll(() => {
    for (const child of started) child.kill('SIGKILL')
  })

  async function start(directory: string, job: string, label = '') {
    const child = fork(script, [directory, job, label], {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    started.push(child)
    await once(child, 'message')
    return { child, exit: once(child, 'exit') }
  }

  it('lose nothing of each other, from two worktrees and while the canvas moves', async () => {
    const repo = await repository()
    const labels = ['a', 'b', 'c']
    const writers = await Promise.all(
      labels.map((label) => start(worktree(repo, `w${label}`), 'write', label)),
    )
    for (const { child } of writers) child.send('go')
    const mover = await openProject(repo)
    for (let i = 0; i < 6; i++) {
      await mover.move(mover.place.kind === 'project' ? 'computer' : 'project')
      await new Promise((done) => setTimeout(done, 40))
    }
    for (const { exit } of writers) expect((await exit)[0]).toBe(0)
    const project = await openProject(repo)
    const [main, ...others] = project.files()
    await main?.sync(0)
    const wanted = labels.flatMap((label) => Array.from({ length: 15 }, (_, i) => `${label}${i}`))
    expect(
      main
        ?.list()
        .map((artboard) => artboard.name)
        .sort(),
    ).toEqual(wanted.map((name) => `${name}!`).sort())
    expect((await main?.comments())?.map((entry) => (entry as { id: string }).id).sort()).toEqual(
      [...wanted].sort(),
    )
    expect(others).toHaveLength(9)
    expect(await readdir(path.join(home, 'locks'))).toEqual([])
  }, 60_000)

  it('leave a whole canvas when one is killed at any moment of a move', async () => {
    const repo = await repository()
    const project = await openProject(repo)
    await full(project)
    await project.createFile('Many')
    await project
      .file('many')
      ?.create(
        Array.from({ length: 40 }, (_, i) => ({ name: `M${i}`, html: 'x'.repeat(20_000 + i) })),
      )
    const before = await seen(repo)
    const record = path.join(project.root, PROJECT_RECORD)
    for (let i = 0; i < 16; i++) {
      const { child, exit } = await start(repo, 'move')
      child.send('go')
      // While it copies, or while it cleans up after itself.
      for (;;) {
        const { move } = JSON.parse(await readFile(record, 'utf8'))
        if (move?.copied === (i % 2 === 1)) break
      }
      await new Promise((done) => setTimeout(done, i / 2))
      child.kill('SIGKILL')
      await exit
      expect(await seen(repo)).toEqual(before)
    }
  }, 60_000)
})

describe('withLock', () => {
  it('takes over the lock of a process that died, and one left without a sign of life', async () => {
    const target = path.join(dir, 'thing')
    let lock = ''
    await withLock(target, async () => {
      lock = path.join(home, 'locks', (await readdir(path.join(home, 'locks')))[0] as string)
      await expect(withLock(target, async () => {}, { wait: 0 })).rejects.toThrow(/still working/)
    })
    const { pid } = JSON.parse(await withLock(target, () => readFile(lock, 'utf8')))
    expect(pid).toBe(process.pid)
    const dead = execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).trim()
    const { hostname } = await import('node:os')
    await writeFile(lock, JSON.stringify({ pid: Number(dead), host: hostname() }))
    expect(await withLock(target, async () => 1, { wait: 200 })).toBe(1)
    // Of a process that lives: wait.
    await writeFile(lock, JSON.stringify({ pid: process.pid, host: hostname() }))
    await expect(withLock(target, async () => 1, { wait: 60 })).rejects.toThrow(/still working/)
    await rm(lock)
  })

  it('still runs, in line in this process, where the lock cannot be written', async () => {
    await writeFile(home, 'a file, not a folder')
    const order: number[] = []
    await Promise.all(
      [1, 2].map((n) =>
        withLock(dir, async () => {
          order.push(n)
          await new Promise((done) => setTimeout(done, 5))
          order.push(n)
        }),
      ),
    )
    expect(order).toEqual([1, 1, 2, 2])
  })
})
