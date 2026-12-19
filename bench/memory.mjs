#!/usr/bin/env node
// Memory bench of the React canvas: live iframes for every artboard (`alwaysLive`) against the
// default virtualization (stills). See bench/README.md.
//
//   npm run bench:memory
//   BENCH_RUNS=2 BENCH_N=12,24 BENCH_VIEWS=overview npm run bench:memory
//
// Env: BENCH_RUNS (3), BENCH_N (12,24,48), BENCH_MODES (live,stills), BENCH_VIEWS
// (overview,work), BENCH_HEADED=1 (a visible window), BENCH_CHANNEL (e.g. chrome; default: the
// Chromium bundled with playwright-core, else the installed Google Chrome), BENCH_EXECUTABLE (a
// browser binary), BENCH_SETTLE_MS (5000).
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { hostname, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'

const run = promisify(execFile)
const repo = fileURLToPath(new URL('..', import.meta.url))
const benchRoot = join(repo, 'examples/bench')
const configFile = join(benchRoot, 'vite.config.ts')

const list = (value, fallback) => (value ? value.split(',').map((item) => item.trim()) : fallback)
const RUNS = Number(process.env.BENCH_RUNS) || 3
const COUNTS = list(process.env.BENCH_N, ['12', '24', '48']).map(Number)
const MODES = list(process.env.BENCH_MODES, ['live', 'stills'])
const VIEWS = list(process.env.BENCH_VIEWS, ['overview', 'work'])
const HEADED = process.env.BENCH_HEADED === '1'
const SETTLE_MS = Number(process.env.BENCH_SETTLE_MS) || 5000
const GC_WAIT_MS = 2000
const READY_TIMEOUT_MS = 300_000
const VIEWPORT = { width: 1600, height: 900 }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const mb = (bytes) => bytes / 1024 / 1024

async function launch() {
  const options = { headless: !HEADED }
  if (process.env.BENCH_EXECUTABLE) {
    return {
      browser: await chromium.launch({ ...options, executablePath: process.env.BENCH_EXECUTABLE }),
      how: `executablePath ${process.env.BENCH_EXECUTABLE}`,
    }
  }
  if (process.env.BENCH_CHANNEL) {
    const channel = process.env.BENCH_CHANNEL
    return { browser: await chromium.launch({ ...options, channel }), how: `channel ${channel}` }
  }
  try {
    return { browser: await chromium.launch(options), how: 'bundled' }
  } catch (error) {
    if (!/Executable doesn't exist/i.test(String(error))) throw error
    return {
      browser: await chromium.launch({ ...options, channel: 'chrome' }),
      how: 'channel chrome (bundled Chromium not installed)',
    }
  }
}

/** Every process below this one (the browser and its helpers; vite runs in this process). */
async function browserProcesses() {
  const { stdout } = await run('ps', ['-A', '-o', 'pid=,ppid=,rss=,command='], {
    maxBuffer: 64 << 20,
  })
  const rows = stdout
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map(([, pid, ppid, rss, command]) => ({
      pid: Number(pid),
      ppid: Number(ppid),
      rssKb: Number(rss),
      command,
    }))
  const found = []
  const queue = [process.pid]
  while (queue.length) {
    const parent = queue.shift()
    for (const row of rows) {
      if (row.ppid !== parent) continue
      // `ps` itself is a child of this process too.
      if (/^ps\b|\/ps\b/.test(row.command.split(' ')[0])) continue
      found.push(row)
      queue.push(row.pid)
    }
  }
  return found.map((row) => ({
    pid: row.pid,
    rss: row.rssKb * 1024,
    type: row.command.match(/--type=([\w-]+)/)?.[1] ?? 'browser',
    utility: row.command.match(/--utility-sub-type=([\w.]+)/)?.[1],
  }))
}

/** Physical footprint per pid (macOS `footprint`), or undefined where it is not available. */
async function footprints(pids) {
  if (process.platform !== 'darwin') return undefined
  const dir = await mkdtemp(join(tmpdir(), 'c4a-bench-'))
  const file = join(dir, 'footprint.json')
  try {
    await run(
      '/usr/bin/footprint',
      ['--noCategories', '-f', 'bytes', '-j', file, ...pids.flatMap((pid) => ['-p', String(pid)])],
      { maxBuffer: 64 << 20 },
    )
    const json = JSON.parse(await readFile(file, 'utf8'))
    const byPid = new Map()
    for (const entry of json.processes ?? []) {
      byPid.set(entry.pid, entry.auxiliary?.phys_footprint ?? entry.footprint)
    }
    return { byPid, total: json['total footprint'], errors: json.errors ?? [] }
  } catch {
    return undefined
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function measureMemory() {
  const processes = await browserProcesses()
  const fp = await footprints(processes.map((entry) => entry.pid))
  const metric = fp && fp.byPid.size === processes.length ? 'phys_footprint' : 'rss'
  const rows = processes.map((entry) => ({
    ...entry,
    footprint: fp?.byPid.get(entry.pid),
    value: metric === 'phys_footprint' ? fp.byPid.get(entry.pid) : entry.rss,
  }))
  const byType = {}
  for (const row of rows) {
    const key = row.utility ? `utility:${row.utility}` : row.type
    byType[key] = (byType[key] ?? 0) + row.value
  }
  return {
    metric,
    total: rows.reduce((sum, row) => sum + row.value, 0),
    totalRss: rows.reduce((sum, row) => sum + row.rss, 0),
    footprintSummary: fp?.total,
    processes: rows.length,
    byType,
    rows,
  }
}

/** Fixed JPEGs for the sample photos (picsum URLs), drawn once by the browser from a seed. */
async function makeImages(browser, sizes) {
  const page = await browser.newPage()
  const images = await page.evaluate(async (list) => {
    const out = {}
    for (const { key, seed, width, height } of list) {
      let state = [...seed].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)
      const random = () => {
        state = (state * 1664525 + 1013904223) >>> 0
        return state / 2 ** 32
      }
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')
      const hue = random() * 360
      const gradient = context.createLinearGradient(0, 0, width, height)
      gradient.addColorStop(0, `hsl(${hue} 45% 35%)`)
      gradient.addColorStop(1, `hsl(${(hue + 60) % 360} 50% 70%)`)
      context.fillStyle = gradient
      context.fillRect(0, 0, width, height)
      for (let i = 0; i < 400; i++) {
        context.fillStyle = `hsla(${(hue + random() * 120) % 360} 60% ${30 + random() * 50}% / 0.35)`
        context.beginPath()
        context.arc(
          random() * width,
          random() * height,
          4 + random() * width * 0.08,
          0,
          Math.PI * 2,
        )
        context.fill()
      }
      // Grain so the JPEG weighs about what a photo of that size does.
      const pixels = context.getImageData(0, 0, width, height)
      for (let i = 0; i < pixels.data.length; i += 4) {
        const noise = (random() - 0.5) * 28
        pixels.data[i] += noise
        pixels.data[i + 1] += noise
        pixels.data[i + 2] += noise
      }
      context.putImageData(pixels, 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      }
      out[key] = btoa(binary)
    }
    return out
  }, sizes)
  await page.close()
  return new Map(Object.entries(images).map(([key, value]) => [key, Buffer.from(value, 'base64')]))
}

/** The photos the samples ask for: `photo('seed', width, height)` in examples/react/samples.ts. */
async function samplePhotos() {
  const source = await readFile(join(repo, 'examples/react/samples.ts'), 'utf8')
  const sizes = []
  for (const match of source.matchAll(/photo\('([^']+)'(?:,\s*(\d+),\s*(\d+))?\)/g)) {
    const [, seed, width = '960', height = '640'] = match
    sizes.push({
      key: `${seed}/${width}/${height}`,
      seed,
      width: Number(width),
      height: Number(height),
    })
  }
  return sizes
}

async function runCase(url, images, { mode, view, n }) {
  const { browser, how } = await launch()
  const started = Date.now()
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 })
    const network = { images: 0, missing: 0, blocked: 0 }
    await context.route(/^https?:\/\//, async (route) => {
      const request = new URL(route.request().url())
      if (request.origin === new URL(url).origin) return route.continue()
      const photo = request.hostname === 'picsum.photos' && request.pathname.match(/^\/seed\/(.+)$/)
      const body = photo ? images.get(photo[1]) : undefined
      if (body) {
        network.images += 1
        return route.fulfill({
          status: 200,
          contentType: 'image/jpeg',
          body,
          headers: { 'cache-control': 'max-age=3600' },
        })
      }
      if (photo) network.missing += 1
      else network.blocked += 1
      return route.abort()
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(String(error)))
    await page.goto(`${url}?n=${n}&mode=${mode}&view=${view}`)
    try {
      await page.waitForFunction(() => window.__benchReady === true, undefined, {
        timeout: READY_TIMEOUT_MS,
        polling: 250,
      })
    } catch (error) {
      const state = await page
        .evaluate(() => ({ counts: window.__benchCounts?.(), info: window.__benchInfo }))
        .catch(() => undefined)
      throw new Error(`${String(error).split('\n')[0]} ${JSON.stringify(state)}`)
    }
    const readyMs = Date.now() - started
    await sleep(SETTLE_MS)

    const session = await context.newCDPSession(page)
    await session.send('HeapProfiler.enable')
    await session.send('HeapProfiler.collectGarbage')
    // Out-of-process iframes (if the browser isolates the sandboxed artboards) have their own heap.
    let oopifs = 0
    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue
      try {
        const frameSession = await context.newCDPSession(frame)
        await frameSession.send('HeapProfiler.collectGarbage')
        oopifs += 1
      } catch {
        // Same process as the page: collected above.
      }
    }
    await sleep(GC_WAIT_MS)

    await session.send('Performance.enable')
    const { metrics } = await session.send('Performance.getMetrics')
    const metric = (name) => metrics.find((entry) => entry.name === name)?.value
    const counts = await page.evaluate(() => window.__benchCounts?.())
    const info = await page.evaluate(() => window.__benchInfo)
    const memory = await measureMemory()
    return {
      mode,
      view,
      n,
      browser: `${browser.browserType().name()} ${browser.version()}`,
      launch: how,
      headless: !HEADED,
      readyMs,
      counts,
      thumbnails: info?.thumbnails,
      frames: page.frames().length - 1,
      oopifs,
      jsHeapUsed: metric('JSHeapUsedSize'),
      jsHeapTotal: metric('JSHeapTotalSize'),
      network,
      errors,
      memory,
    }
  } finally {
    await browser.close()
  }
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

function summarize(results) {
  const groups = new Map()
  for (const result of results) {
    const key = `${result.view}|${result.n}|${result.mode}`
    groups.set(key, [...(groups.get(key) ?? []), result])
  }
  const rows = []
  for (const [key, group] of groups) {
    const [view, n, mode] = key.split('|')
    const totals = group.map((result) => mb(result.memory.total))
    const heaps = group.map((result) => mb(result.jsHeapUsed))
    const renderers = group.map((result) => mb(result.memory.byType.renderer ?? 0))
    const gpu = group.map((result) => mb(result.memory.byType['gpu-process'] ?? 0))
    rows.push({
      view,
      n: Number(n),
      mode,
      runs: group.length,
      metric: [...new Set(group.map((result) => result.memory.metric))].join('/'),
      total: median(totals),
      min: Math.min(...totals),
      max: Math.max(...totals),
      renderer: median(renderers),
      gpu: median(gpu),
      heap: median(heaps),
      iframes: group[0].counts?.iframes,
      stills: group[0].counts?.stills,
      zoom: group[0].counts?.zoom,
    })
  }
  return rows
}

function table(rows) {
  const fixed = (value) => value.toFixed(0)
  const lines = [
    '| View | Artboards | Mode | Browser total, MB (median, min–max) | Renderers, MB | GPU, MB | Page JS heap, MB | Live iframes | Stills | vs live |',
    '| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  const sorted = [...rows].sort(
    (a, b) => a.view.localeCompare(b.view) || a.n - b.n || a.mode.localeCompare(b.mode),
  )
  for (const row of sorted) {
    const live = rows.find(
      (other) => other.view === row.view && other.n === row.n && other.mode === 'live',
    )
    const change =
      row.mode !== 'live' && live ? `${((row.total / live.total - 1) * 100).toFixed(0)}%` : ''
    lines.push(
      `| ${row.view} | ${row.n} | ${row.mode} | ${fixed(row.total)} (${fixed(row.min)}–${fixed(row.max)}) | ${fixed(row.renderer)} | ${fixed(row.gpu)} | ${row.heap.toFixed(1)} | ${row.iframes} | ${row.stills} | ${change} |`,
    )
  }
  return lines.join('\n')
}

async function machine() {
  const sh = async (command, args) => {
    try {
      return (await run(command, args)).stdout.trim()
    } catch {
      return undefined
    }
  }
  return {
    platform: process.platform,
    cpu: await sh('sysctl', ['-n', 'machdep.cpu.brand_string']),
    model: await sh('sysctl', ['-n', 'hw.model']),
    os: process.platform === 'darwin' ? (await sh('sw_vers', [])).replace(/\s+/g, ' ') : undefined,
    memoryGb: Math.round(totalmem() / 1024 ** 3),
    node: process.version,
  }
}

async function main() {
  console.log('Building examples/bench…')
  await build({ root: benchRoot, configFile, logLevel: 'error' })
  const server = await preview({
    root: benchRoot,
    configFile,
    logLevel: 'warn',
    preview: { port: 4179, host: '127.0.0.1' },
  })
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('vite preview gave no URL')

  const { browser, how } = await launch()
  const images = await makeImages(browser, await samplePhotos())
  console.log(
    `Browser: ${browser.version()} (${how}, ${HEADED ? 'headed' : 'headless'}); ${images.size} fixed photos`,
  )
  await browser.close()

  const cases = []
  for (let runIndex = 0; runIndex < RUNS; runIndex++) {
    for (const view of VIEWS)
      for (const n of COUNTS)
        for (const mode of MODES) cases.push({ mode, view, n, run: runIndex + 1 })
  }
  const results = []
  const failures = []
  const begin = Date.now()
  for (const [index, entry] of cases.entries()) {
    const label = `[${index + 1}/${cases.length}] ${entry.view} n=${entry.n} ${entry.mode} run ${entry.run}`
    try {
      const result = await runCase(url, images, entry)
      results.push({ ...result, run: entry.run })
      console.log(
        `${label}: ${mb(result.memory.total).toFixed(0)} MB (${result.memory.metric}, ${result.memory.processes} processes), heap ${mb(result.jsHeapUsed).toFixed(1)} MB, ${result.counts?.iframes} iframes / ${result.counts?.stills} stills, ready in ${(result.readyMs / 1000).toFixed(1)} s`,
      )
    } catch (error) {
      failures.push({ ...entry, error: String(error) })
      console.log(`${label}: FAILED ${String(error).split('\n')[0]}`)
    }
  }
  await server.close()

  const rows = summarize(results)
  const markdown = table(rows)
  console.log(`\n${markdown}\n`)
  const info = await machine()
  const date = new Date().toISOString().slice(0, 10)
  const name = `${date}-${(info.model ?? hostname()).replace(/[^\w.-]+/g, '-')}`
  await mkdir(join(repo, 'bench/results'), { recursive: true })
  const file = join(repo, 'bench/results', `${name}.json`)
  await writeFile(
    file,
    `${JSON.stringify(
      {
        date: new Date().toISOString(),
        machine: info,
        browser: results[0]?.browser,
        launch: results[0]?.launch,
        headless: !HEADED,
        viewport: VIEWPORT,
        settleMs: SETTLE_MS,
        gcWaitMs: GC_WAIT_MS,
        runs: RUNS,
        durationS: Math.round((Date.now() - begin) / 1000),
        summary: rows,
        failures,
        results,
      },
      null,
      2,
    )}\n`,
  )
  console.log(`Raw results: ${file}`)
  if (failures.length) process.exitCode = 1
}

await main()
