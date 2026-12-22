/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { StudioUpdate } from '@canvas4agents/studio/server'

const PACKAGE = '@canvas4agents/mcp'
const DIST_TAGS = `https://registry.npmjs.org/-/package/${PACKAGE}/dist-tags`
const CHANGELOG = 'https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md'
/** The registry is asked at most this often, by all the servers of this machine together. */
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000
/** How often a running server looks at the saved answer (another server's check or dismissal). */
const TICK_MS = 60 * 60 * 1000
const TIMEOUT_MS = 5000

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

/** Whether `version` comes after `current` (semver precedence); `false` when either is not one. */
export function isNewer(version: string, current: string): boolean {
  const a = VERSION.exec(version)
  const b = VERSION.exec(current)
  if (!a || !b) return false
  for (const part of [1, 2, 3]) {
    const difference = Number(a[part]) - Number(b[part])
    if (difference) return difference > 0
  }
  // The release comes after its prereleases.
  if (!a[4] || !b[4]) return !a[4] && Boolean(b[4])
  const left = a[4].split('.')
  const right = b[4].split('.')
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const x = left[index]
    const y = right[index]
    if (x === undefined || y === undefined) return y === undefined
    if (x === y) continue
    const numeric = [x, y].map((id) => /^\d+$/.test(id))
    if (numeric[0] && numeric[1]) return Number(x) > Number(y)
    if (numeric[0] !== numeric[1]) return Boolean(numeric[1])
    return x > y
  }
  return false
}

/** How a person gets the new version: what to do, and the text to copy when there is one. */
export type UpdateSteps = Pick<StudioUpdate, 'how' | 'command'>

/**
 * The steps for the way this server was installed, from the path of its code; `undefined` for a
 * local build (not in a `node_modules`), which has nothing to update.
 */
export function updateSteps(file: string): UpdateSteps | undefined {
  const path = file.replaceAll('\\', '/')
  const at = path.lastIndexOf(`/node_modules/${PACKAGE}/`)
  if (at < 0) return undefined
  const root = path.slice(0, at)
  if (/\/_npx\/[^/]+$/.test(root)) {
    // npx writes what it was asked for next to the packages: a version there stays as it is.
    let asked: unknown
    try {
      asked = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))._npx?.packages
    } catch {}
    const pinned =
      Array.isArray(asked) &&
      asked.some((spec) => String(spec).startsWith(`${PACKAGE}@`) && spec !== `${PACKAGE}@latest`)
    return pinned
      ? {
          how: "Use this package in your agent's MCP settings, then restart the agent.",
          command: `${PACKAGE}@latest`,
        }
      : { how: 'Restart your agent to get it.' }
  }
  const global = /\/lib$|\/npm$/.test(root)
  return {
    how: 'Run this, then restart your agent.',
    command: `npm install ${global ? '-g ' : ''}${PACKAGE}@latest`,
  }
}

/** Where the last answer is kept, for every server of this person. */
export function updateCacheFile(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  return join(env.XDG_CACHE_HOME || join(home, '.cache'), 'canvas4agents', 'update.json')
}

type Saved = { checkedAt?: number; latest?: string; dismissed?: string }

export type UpdateCheckOptions = {
  /** The version running. */
  current: string
  steps: UpdateSteps
  /** Default {@link updateCacheFile}. */
  file?: string
  fetch?: typeof fetch
  now?: () => number
}

export type UpdateCheck = {
  /** The new version, unless there is none or the person dismissed it. */
  notice(): StudioUpdate | undefined
  /** Never shows this version again, in any server of this machine. */
  dismiss(version: string): Promise<void>
  /** Looks now: at the saved answer, and at the registry when that is a day old. Never rejects. */
  check(): Promise<void>
  /** Checks now and while the server runs, without keeping the process alive. */
  start(): void
}

/** Tells when npm has a newer version. It only reads the registry: it installs nothing. */
export function createUpdateCheck(options: UpdateCheckOptions): UpdateCheck {
  const file = options.file ?? updateCacheFile()
  const now = options.now ?? Date.now
  let saved: Saved = {}

  const load = async () => {
    try {
      const value: unknown = JSON.parse(await readFile(file, 'utf8'))
      if (value && typeof value === 'object') saved = value as Saved
    } catch {}
  }
  const save = async (change: Saved) => {
    // What another server wrote meanwhile stays.
    await load()
    saved = { ...saved, ...change }
    try {
      await mkdir(dirname(file), { recursive: true })
      const temporary = `${file}.${process.pid}`
      await writeFile(temporary, JSON.stringify(saved))
      await rename(temporary, file)
    } catch {}
  }

  const check = async () => {
    await load()
    const age = now() - (typeof saved.checkedAt === 'number' ? saved.checkedAt : 0)
    if (age >= 0 && age < CHECK_EVERY_MS) return
    try {
      const response = await (options.fetch ?? fetch)(DIST_TAGS, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!response.ok) return
      const { latest } = (await response.json()) as { latest?: unknown }
      if (typeof latest !== 'string' || !VERSION.test(latest)) return
      await save({ checkedAt: now(), latest })
    } catch {}
  }

  return {
    notice() {
      const { latest, dismissed } = saved
      if (typeof latest !== 'string' || latest === dismissed) return undefined
      if (!isNewer(latest, options.current)) return undefined
      return { current: options.current, latest, url: CHANGELOG, ...options.steps }
    },
    dismiss: (version) => save({ dismissed: version }),
    check,
    start() {
      void check()
      setInterval(() => void check(), TICK_MS).unref()
    },
  }
}

/** What the agent reads with a tool's result, to pass on. */
export function updateText({ current, latest, how, command, url }: StudioUpdate): string {
  return (
    `canvas4agents ${latest} is available (running: ${current}). After you finish what the user ` +
    `asked, tell them once, with how to update: ${how}${command ? ` ${command}` : ''} ` +
    `What's new: ${url}`
  )
}
