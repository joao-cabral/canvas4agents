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

// Install tabs: one client at a time; without JS every panel shows.
for (const tabs of document.querySelectorAll<HTMLElement>('[data-tabs]')) {
  const list = [...tabs.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  const select = (tab: HTMLButtonElement, focus = false) => {
    for (const other of list) {
      const on = other === tab
      other.setAttribute('aria-selected', String(on))
      other.tabIndex = on ? 0 : -1
      const panel = document.getElementById(other.getAttribute('aria-controls') ?? '')
      if (panel) panel.hidden = !on
    }
    if (focus) tab.focus()
  }
  list.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab))
    tab.addEventListener('keydown', (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
      if (!step) return
      event.preventDefault()
      const next = list[(i + step + list.length) % list.length]
      if (next) select(next, true)
    })
  })
  if (list[0]) select(list[0])
}

// Early access: the waitlist form posts JSON to the API and shows its state inline.
const WAITLIST_API = 'https://api.canvas4agents.dev/waitlist'
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/

for (const form of document.querySelectorAll<HTMLFormElement>('[data-waitlist]')) {
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null
  const email = field('email')
  const emailError = email && document.getElementById(email.getAttribute('aria-describedby') ?? '')
  const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]')
  const status = form.querySelector<HTMLElement>('.waitlist-status')
  if (!email || !submit || !status) continue

  const label = submit.textContent ?? ''
  const set = (state: 'idle' | 'sending' | 'done' | 'error', message = '', button = label) => {
    form.dataset.state = state
    status.textContent = message
    submit.textContent = button
    submit.disabled = state === 'sending' || state === 'done'
  }
  const invalid = (message: string) => {
    email.setAttribute('aria-invalid', 'true')
    if (emailError) emailError.textContent = message
    email.focus()
  }
  const valid = () => {
    email.removeAttribute('aria-invalid')
    if (emailError) emailError.textContent = ''
  }
  email.addEventListener('input', valid)

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (form.dataset.state === 'sending' || form.dataset.state === 'done') return
    const address = email.value.trim()
    if (!EMAIL.test(address)) {
      set('idle')
      invalid(address ? 'Check the e-mail address.' : 'Enter your e-mail address.')
      return
    }
    const interests = [
      ...form.querySelectorAll<HTMLInputElement>('input[name="interests"]:checked'),
    ].map((box) => box.value)
    valid()
    set('sending', 'Sending…', 'Sending…')
    try {
      const response = await fetch(WAITLIST_API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: address,
          interests,
          agent: field('agent')?.value ?? '',
          note: field('note')?.value.trim() ?? '',
          page: form.dataset.page ?? '',
          website: field('website')?.value ?? '',
        }),
      })
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (response.ok && result.ok) {
        set('done', "You're on the list. We'll write when it opens.", 'Joined')
      } else if (response.status === 400 && result.error === 'email') {
        set('idle')
        invalid('Check the e-mail address.')
      } else {
        set('error', 'Could not join the list. Try again.', 'Try again')
      }
    } catch {
      set('error', 'Could not reach the server. Check your connection and try again.', 'Try again')
    }
  })
}

const root = document.getElementById('scene')
const toggle = document.getElementById('scene-toggle')

if (root) {
  const scene = createScene(root, root.dataset.frame === 'terminal' ? 'terminal' : 'opencode')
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
