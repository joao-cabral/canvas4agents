import { createScene } from './scene'

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  const code = button.closest('[data-code]')?.querySelector('code')
  if (!code || !navigator.clipboard) continue
  button.hidden = false
  button.setAttribute('aria-label', `Copy ${code.textContent ?? ''}`)
  let timer = 0
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent ?? '')
      button.textContent = 'Copied'
    } catch {
      button.textContent = 'Select it'
    }
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      button.textContent = 'Copy'
    }, 1600)
  })
}

const root = document.getElementById('scene')
const toggle = document.getElementById('scene-toggle')

if (root) {
  const scene = createScene(root)
  const LOOP = scene.loop
  const FINAL = scene.final
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  // ?t=12.5 holds the scene at one moment (for screenshots and reviews).
  const params = new URLSearchParams(location.search)
  const held = params.has('t') ? Number(params.get('t')) : null
  let t = held ?? 0
  let last = 0
  let raf = 0
  let paused = false
  let inView = true

  const still = () => reduced.matches || held !== null
  const frame = (now: number) => {
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0
    last = now
    t = (t + dt) % LOOP
    scene.render(t)
    raf = requestAnimationFrame(frame)
  }
  const sync = () => {
    const play = !still() && !paused && inView
    cancelAnimationFrame(raf)
    raf = 0
    last = 0
    if (play) raf = requestAnimationFrame(frame)
    else scene.render(still() ? (held ?? FINAL) : t)
    if (toggle) {
      toggle.hidden = still()
      toggle.textContent = paused ? 'Play animation' : 'Pause animation'
      toggle.setAttribute('aria-pressed', String(paused))
    }
  }

  const relayout = () => {
    scene.layout()
    if (!raf) scene.render(still() ? (held ?? FINAL) : t)
  }
  scene.layout()
  new ResizeObserver(relayout).observe(root)
  window.addEventListener('resize', relayout)
  document.fonts?.ready.then(relayout)
  new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? true
    sync()
  }).observe(root)
  reduced.addEventListener('change', sync)
  toggle?.addEventListener('click', () => {
    paused = !paused
    sync()
  })
  sync()
}
