# Memory bench

How much memory the React canvas (`ArtboardCanvas`) saves by virtualizing artboards: only the
artboard in use and the ones on screen stay live iframes (a document plus the bridge each); the
others, and all of them below 45% zoom, become still images rendered by the bridge's `thumbnail`
command (see `packages/canvas4agents/src/react/canvas/residency.ts`). The baseline passes every id
in `alwaysLive`, so every artboard stays an iframe at any zoom.

## Run it

```sh
npm install
npm run bench:memory
```

Node 22+ and macOS for the physical footprint (elsewhere it falls back to RSS). The script builds
`examples/bench` with Vite, serves it with `vite preview` inside the same Node process, and drives
the browser with `playwright-core`. It uses the Chromium bundled with `playwright-core` when it is
installed (`npx playwright-core install chromium`), otherwise the installed Google Chrome
(`channel: 'chrome'`).

Options (environment variables):

| Variable           | Default         |                                                                        |
| ------------------ | --------------- | ---------------------------------------------------------------------- |
| `BENCH_RUNS`       | `3`             | runs per case, each in a fresh browser                                 |
| `BENCH_N`          | `12,24,48`      | artboard counts                                                        |
| `BENCH_MODES`      | `live,stills`   | `live` = `alwaysLive` with every id; `stills` = default virtualization |
| `BENCH_VIEWS`      | `overview,work` | see below                                                              |
| `BENCH_HEADED`     | unset           | `1` opens a visible window instead of headless                         |
| `BENCH_CHANNEL`    | unset           | a Playwright channel, e.g. `chrome`                                    |
| `BENCH_EXECUTABLE` | unset           | path of a Chromium-based browser                                       |
| `BENCH_SETTLE_MS`  | `5000`          | wait after the page is ready                                           |

To look at the page by hand: `npx vite examples/bench`, then open
`/?n=24&mode=stills&view=overview` (the photos then come from the network).

## What it does

For every case (mode × view × artboard count) and run:

1. A fresh browser, viewport 1600 × 900, device scale factor 1.
2. Opens `examples/bench/?n=…&mode=…&view=…`. The page mounts `useCanvasEditor` and
   `ArtboardCanvas` with N artboards that cycle the 4 samples of `examples/react/samples.ts`
   (unique ids and names).
   - `overview`: the canvas as it opens, fitted to all artboards (about 10% zoom at 12, 5% at
     24 and 48), so in `stills` mode every artboard is a still. Fitting stops at the minimum zoom
     (5%): at 48 artboards about 18 of them are off screen and would stay blank (never loaded)
     until panned to. In `stills` mode the page then pans to them, as a user would, and fits
     again once all have a still, so every case ends with N stills.
   - `work`: the same, then the camera zooms to 100% on the first artboard
     (`editor.camera.focusArtboard`), as when editing. In `stills` mode the artboards on screen
     wake up and the others keep their stills.
3. Waits for `window.__benchReady`: every artboard has loaded its document at least once (the
   bridge's `ready`), no thumbnail is in flight and none was asked or answered for 4.5 s, no
   artboard is blank or still waking, and the DOM shows what the mode promises (N iframes in
   `live`; N still `<img>` in `stills` overview). The page counts thumbnail commands by wrapping
   `editor.send`; the canvas itself is not changed.
4. Waits 5 s, collects garbage through CDP (`HeapProfiler.collectGarbage`) in the page and in
   every out-of-process iframe, waits 2 s.
5. Measures:
   - **Browser total**: the sum over the browser process and all its descendants (renderers,
     GPU, network and storage services) of the physical footprint reported by macOS
     `/usr/bin/footprint` (`phys_footprint`, what Activity Monitor calls Memory). Where
     `footprint` fails it falls back to `ps` RSS; the JSON says which (`memory.metric`), and keeps
     the RSS and the per-process numbers too.
   - **Page JS heap**: `Performance.getMetrics` `JSHeapUsedSize` of the host page.
   - **Live iframes and stills** in the DOM, to prove the mode did what it says.

The table shows the median of the runs with min–max; the raw data goes to
`bench/results/<date>-<machine>.json`.

### Images

The samples show photos from `picsum.photos`. To keep the network out of the numbers, the script
intercepts those requests (Playwright `context.route`) and answers with fixed local JPEGs of the
same pixel size, drawn once per bench by the browser from a seed (gradient, shapes and grain, so
they weigh about what a photo does). Any other outside request is aborted. The sample HTML is not
changed, so stills render the photos as grey boxes exactly as they do with real remote images.

## Limits of the method

- **Shared pages.** RSS counts shared pages (the browser's frameworks, shared memory between
  processes) once per process, so summed RSS overstates. The physical footprint counts only
  memory charged to each process (dirty, compressed, IOSurface/GPU memory it owns), which is
  closer to what the machine pays, but shared memory can still be charged to more than one
  process.
- **Headless vs headed.** Headless Chrome (`--headless`, the new headless mode of the full
  browser) composites without a window; headed adds the window's surfaces and may use more GPU
  memory. Run `BENCH_HEADED=1` to compare.
- **GPU process.** Live iframes raster into GPU tiles held by the GPU process; its share is
  reported separately. On Apple Silicon, GPU memory is unified memory and shows up in the
  footprint.
- **Process model.** Chrome puts the sandboxed artboards (opaque origin) in their own renderer
  processes, shared by several artboards; the page JS heap therefore does not include the
  artboards' heaps, which is why it barely moves.
- **A snapshot, not a session.** It measures a steady state a few seconds after loading. Real use
  (panning, editing, opening and closing artboards) leaves allocator high-water marks that a
  single snapshot does not show. In `stills` mode each artboard is loaded once to render its
  still, one at a time, before going to sleep.
- **Baseline also renders stills.** With `alwaysLive`, the canvas still asks the bridge for a still
  of each live artboard (it is how virtualization keeps them fresh). Those images are small (a 400
  px WebP each) and are part of the baseline as the library ships it.
- **One machine.** Numbers depend on the browser version, the OS and the screen; compare the
  modes within one run, not across machines.

## Results

Run on 2026-12-19: MacBook Pro (Mac17,9), Apple M5 Pro, 24 GB, macOS 26.6.2 (25G83), Node
24.22.1, Google Chrome 159.0.8154.110 headless (`channel: 'chrome'`: the Chromium build
`playwright-core` 1.66 expects was not installed). 2 runs per case instead of 3 to keep the whole
bench near 15 minutes (it took 16). Raw data: `results/2026-12-19-Mac17-9.json`.

Browser total = physical footprint of all browser processes, median of 2 runs (min–max).

| View     | Artboards | Mode   | Browser total, MB | Renderers, MB | GPU, MB | Page JS heap, MB | Live iframes | Stills | vs live |
| -------- | --------: | ------ | ----------------: | ------------: | ------: | ---------------: | -----------: | -----: | ------: |
| overview |        12 | live   |     326 (319–333) |           139 |     105 |              4.0 |           12 |      0 |         |
| overview |        12 | stills |     185 (184–185) |            69 |      43 |              4.0 |            0 |     12 |    −43% |
| overview |        24 | live   |     455 (449–462) |           173 |     187 |              4.3 |           24 |      0 |         |
| overview |        24 | stills |     191 (190–191) |            72 |      43 |              4.3 |            0 |     24 |    −58% |
| overview |        48 | live   |     555 (549–560) |           228 |     206 |              4.9 |           48 |      0 |         |
| overview |        48 | stills |     187 (184–190) |            72 |      46 |              4.7 |            0 |     48 |    −66% |
| work     |        12 | live   |     334 (334–335) |           138 |     114 |              4.0 |           12 |      0 |         |
| work     |        12 | stills |     242 (240–244) |           102 |      65 |              4.1 |            2 |     10 |    −28% |
| work     |        24 | live   |     471 (459–483) |           175 |     199 |              4.3 |           24 |      0 |         |
| work     |        24 | stills |     250 (249–250) |           108 |      64 |              4.3 |            2 |     22 |    −47% |
| work     |        48 | live   |     552 (545–559) |           226 |     208 |              4.9 |           48 |      0 |         |
| work     |        48 | stills |     246 (239–253) |           107 |      69 |              4.8 |            2 |     46 |    −55% |

"Renderers" and "GPU" are part of the total; the rest is the browser process (~55–65 MB) and the
network and storage services (~17 MB), about the same in both modes.

Reading:

- **24 artboards zoomed out: 455 MB live vs 191 MB with stills, −58%.** With stills the cost
  stays flat (~185–190 MB) whatever the number of artboards; live grows with each one.
- **Working at 100%** two artboards stay live (the one in view and its neighbour), so the saving
  is smaller: −28% at 12 artboards, −47% at 24, −55% at 48.
- Most of the saving is in the GPU process (rasterized tiles of the live iframes) and in the
  renderers holding the artboard documents.
- Live does not grow linearly: from 24 artboards up the fit is already at the minimum zoom (5%),
  so each live artboard rasterizes only a small area.
- The page's own JS heap barely moves (4–5 MB): the artboards run in separate renderer processes
  (Chrome isolates sandboxed iframes), and the stills are small WebP blobs.
- **Summed RSS tells a weaker story** (it double counts shared pages): for example 24 artboards
  zoomed out is ~950 MB live vs ~705 MB with stills (−26%), and at 100% ~975 vs ~860 MB (−12%).
  The JSON keeps RSS per process for every run.
- Variance between runs was small (within ±3% of the median for every case).
- Time to steady state is the price: with stills each artboard is loaded once, one at a time,
  to render its still (about 1.7 s each: 24 s for 12 artboards, 89 s for 48), while live is
  ready in 8–13 s.
