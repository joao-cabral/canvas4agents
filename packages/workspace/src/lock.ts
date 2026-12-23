/// <reference types="node" />
// One writer at a time for files that several processes change: two sessions, each with its own
// server, may work on the same canvas.
import { createHash, randomBytes } from 'node:crypto'
import { readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { canonical, canvasHome, ensureFolder } from './canvas-home.js'

/** A lock not refreshed for this long was left behind. */
const STALE_MS = 30_000
const REFRESH_MS = 5_000
const WAIT_MS = 60_000

/** Somebody else kept the lock for the whole wait. */
export class LockedError extends Error {
  override name = 'LockedError'
}

/** The last holder of each lock in this process: the next one waits for it. */
const queues = new Map<string, Promise<unknown>>()

const lockFile = (target: string) =>
  path.join(
    canvasHome(),
    'locks',
    `${createHash('sha256').update(canonical(target)).digest('hex').slice(0, 24)}.lock`,
  )

/**
 * Runs `task` while no other `withLock` of the same `target` (a path, which need not exist) runs,
 * in this process or another of this person. The lock is a file in {@link canvasHome}, never next
 * to the target; one left by a process that died is taken over. Where that folder cannot be
 * written, only this process is kept in line. `wait` (ms, default a minute): then it rejects with
 * a {@link LockedError}. Do not nest two of the same target.
 */
export function withLock<T>(
  target: string,
  task: () => Promise<T>,
  options: { wait?: number } = {},
): Promise<T> {
  const file = lockFile(target)
  const wait = options.wait ?? WAIT_MS
  const before = queues.get(file)
  if (before && !wait) return Promise.reject(busy(target))
  const run = (before ?? Promise.resolve()).then(() => hold(file, target, task, wait))
  const settled = run.then(
    () => {},
    () => {},
  )
  queues.set(file, settled)
  void settled.then(() => {
    if (queues.get(file) === settled) queues.delete(file)
  })
  return run
}

/** {@link withLock} of several targets, always taken in the same order. */
export function withLocks<T>(
  targets: readonly string[],
  task: () => Promise<T>,
  options: { wait?: number } = {},
): Promise<T> {
  const ordered = [...new Map(targets.map((target) => [lockFile(target), target]))].sort(
    ([a], [b]) => (a < b ? -1 : 1),
  )
  return ordered.reduceRight<() => Promise<T>>(
    (inner, [, target]) =>
      () =>
        withLock(target, inner, options),
    task,
  )()
}

const busy = (target: string) =>
  new LockedError(`Another canvas4agents is still working on ${target}. Try again in a moment.`)

async function hold<T>(
  file: string,
  target: string,
  task: () => Promise<T>,
  wait: number,
): Promise<T> {
  const owner = JSON.stringify({
    pid: process.pid,
    host: hostname(),
    id: randomBytes(8).toString('hex'),
  })
  try {
    await acquire(file, target, owner, wait)
  } catch (error) {
    if (UNWRITABLE.includes((error as NodeJS.ErrnoException).code ?? '')) return task()
    throw error
  }
  const refresh = setInterval(() => {
    const now = new Date()
    utimes(file, now, now).catch(() => {})
  }, REFRESH_MS)
  refresh.unref()
  try {
    return await task()
  } finally {
    clearInterval(refresh)
    // Not when another took it over (this process was stopped for long).
    if ((await readFile(file, 'utf8').catch(() => '')) === owner) {
      await rm(file, { force: true }).catch(() => {})
    }
  }
}

const UNWRITABLE = ['EACCES', 'EPERM', 'EROFS', 'ENOTDIR']

async function acquire(file: string, target: string, owner: string, wait: number): Promise<void> {
  await ensureFolder(path.dirname(file))
  const until = Date.now() + wait
  for (;;) {
    if (await createNew(file, owner)) return
    if (await abandoned(file)) await takeAway(file)
    else if (Date.now() >= until) throw busy(target)
    else await delay(10 + Math.random() * 30)
  }
}

/** Writes a file that must not exist; `false` when it does. */
async function createNew(file: string, text: string): Promise<boolean> {
  try {
    await writeFile(file, text, { flag: 'wx', mode: 0o600 })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

async function abandoned(file: string): Promise<boolean> {
  const info = await stat(file).catch(() => undefined)
  if (!info) return false
  if (Date.now() - info.mtimeMs > STALE_MS) return true
  try {
    const { pid, host } = JSON.parse(await readFile(file, 'utf8')) as { pid: number; host: string }
    return host === hostname() && !running(pid)
  } catch {
    // Being written or removed right now.
    return false
  }
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

/** Removes an abandoned lock, one process at a time: a second one could remove the next lock. */
async function takeAway(file: string): Promise<void> {
  const gate = `${file}.taking`
  if (!(await createNew(gate, ''))) {
    const info = await stat(gate).catch(() => undefined)
    if (info && Date.now() - info.mtimeMs > STALE_MS) await rm(gate, { force: true })
    return void (await delay(10))
  }
  try {
    if (await abandoned(file)) await rm(file, { force: true })
  } finally {
    await rm(gate, { force: true })
  }
}
