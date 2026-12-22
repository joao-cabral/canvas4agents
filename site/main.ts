import { createScene } from './scene'

// Install, "For agents": each client's panel also gets a prompt that asks an agent to do that
// panel's setup. It is built from the panel itself, so the steps are written once.
const PROMPT_CLOSING = [
  'On Windows, npx is a .cmd: run it through cmd /c (command "cmd", args ["/c", "npx", …]).',
  'Replace placeholder paths such as /full/path/to/npx with the real ones on this machine; ask me for the project folder if you cannot tell which one I mean.',
  'If the config file already lists other MCP servers, add canvas4agents next to them and keep the rest.',
  'When you are done, tell me what you changed and what I have to restart.',
].join(' ')

function setupPrompt(client: string, steps: HTMLElement) {
  const parts = [...steps.children].flatMap((child) => {
    if (child.matches('figure')) {
      const code = child.querySelector('code')?.textContent?.trim()
      return code ? [`\`\`\`\n${code}\n\`\`\``] : []
    }
    const text = child.textContent?.replace(/\s+/g, ' ').trim()
    return text ? [text] : []
  })
  return [
    `Set up the canvas4agents MCP server in ${client === 'Other' ? 'my MCP client' : client} on this machine. Follow these steps:`,
    ...parts,
    PROMPT_CLOSING,
  ].join('\n\n')
}

for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-tabs] [role="tab"]')) {
  const panel = document.getElementById(tab.getAttribute('aria-controls') ?? '')
  if (!panel) continue
  const human = document.createElement('div')
  human.dataset.for = 'human'
  human.append(...panel.childNodes)
  const agent = document.createElement('div')
  agent.dataset.for = 'agent'
  agent.hidden = true
  agent.innerHTML = `<p>Paste this into an agent that can run commands and edit files on this machine:</p>
<figure class="code-card code-prompt" data-code>
  <figcaption><span>Prompt</span><button class="copy" type="button" data-copy aria-label="Copy the prompt" hidden>Copy</button></figcaption>
  <pre><code></code></pre>
</figure>`
  const code = agent.querySelector('code')
  if (code) code.textContent = setupPrompt(tab.textContent?.trim() ?? '', human)
  panel.append(human, agent)
}

const MODE_KEY = 'c4a-install-mode'
for (const tabs of document.querySelectorAll<HTMLElement>('[data-tabs]')) {
  const group = tabs.querySelector<HTMLElement>('[data-mode-switch]')
  if (!group) continue
  const buttons = [...group.querySelectorAll<HTMLButtonElement>('[data-mode]')]
  const choose = (mode: string) => {
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
    }
    for (const part of tabs.querySelectorAll<HTMLElement>('[data-for]')) {
      part.hidden = part.dataset.for !== mode
    }
    try {
      localStorage.setItem(MODE_KEY, mode)
    } catch {}
  }
  for (const button of buttons) {
    button.addEventListener('click', () => choose(button.dataset.mode ?? 'human'))
  }
  let saved: string | null = null
  try {
    saved = localStorage.getItem(MODE_KEY)
  } catch {}
  group.hidden = false
  choose(saved === 'agent' ? 'agent' : 'human')
}

// Copy buttons: the whole block confirms the copy; if the clipboard is refused, the code is
// selected so it can be copied by hand.
const COPY_KEYS = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘C' : 'Ctrl+C'
const CHECK =
  '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'

/** The older copy command, through a hidden field: it works where the Clipboard API is refused. */
function copyWithCommand(text: string) {
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
  document.body.append(field)
  field.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {}
  field.remove()
  return ok
}

async function writeClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyWithCommand(text)
  }
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  const block = button.closest<HTMLElement>('[data-code]')
  const code = block?.querySelector('code')
  if (!block || !code) continue
  button.hidden = false
  if (!button.hasAttribute('aria-label')) {
    button.setAttribute('aria-label', `Copy ${code.textContent ?? ''}`)
  }
  button.setAttribute('aria-live', 'polite')
  let timer = 0
  button.addEventListener('click', async () => {
    const copied = await writeClipboard(code.textContent ?? '')
    if (!copied) {
      const range = document.createRange()
      range.selectNodeContents(code)
      getSelection()?.removeAllRanges()
      getSelection()?.addRange(range)
    }
    block.dataset.copyState = copied ? 'copied' : 'failed'
    if (copied) button.innerHTML = `${CHECK}Copied`
    else button.textContent = `Press ${COPY_KEYS}`
    clearTimeout(timer)
    timer = window.setTimeout(
      () => {
        delete block.dataset.copyState
        button.textContent = 'Copy'
      },
      copied ? 1600 : 4000,
    )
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
