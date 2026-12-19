// The hero scene. Two frames share it: 'opencode' (one app window: the chat on the left, the
// Studio panel on the right) and 'terminal' (a terminal with your agent on the left, and the
// browser that opens on the Studio by itself after the agent's first canvas_create). You ask for a
// landing page; the agent builds a small design system and a page from it on the canvas; you edit
// the heading, then point at the button (Chat in OpenCode, a pen sketch in the Studio) and ask for
// a change; the agent makes it. `render(t)` draws any moment from scratch, so the loop, a paused frame and the
// reduced-motion still are all the same code. Times below are on the canvas clock (`s`), which
// starts PRE seconds into the loop, after you send the first message.

type Pt = readonly [number, number]
type Fx = (s: number) => void

export type Frame = 'opencode' | 'terminal'

const H = 672
const PRE = 2.4
// The canvas content (the two artboards) sits at OX, OY in the stage.
const OY = 112

const C = { x: 0, y: 24, w: 340, h: 520 }
const HB = { x: 380, y: 24, w: 500, h: 520 }

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let lo = 0
    let hi = 1
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2
      if (at(x1, x2, mid) < x) lo = mid
      else hi = mid
    }
    return at(y1, y2, (lo + hi) / 2)
  }
}

const ease = bezier(0.2, 0.8, 0.2, 1)
const steady = bezier(0.4, 0, 0.6, 1)
const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const prog = (t: number, at: number, dur: number) => clamp01((t - at) / dur)
const ep = (t: number, at: number, dur: number) => ease(prog(t, at, dur))
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const r2 = (v: number) => Math.round(v * 100) / 100

const memo = new WeakMap<Element, Map<string, string>>()
function css(el: HTMLElement | SVGElement, prop: string, value: string | number) {
  const v = typeof value === 'number' ? String(r2(value)) : value
  let m = memo.get(el)
  if (!m) {
    m = new Map()
    memo.set(el, m)
  }
  if (m.get(prop) === v) return
  m.set(prop, v)
  el.style.setProperty(prop, v)
}
function text(el: HTMLElement, value: string) {
  let m = memo.get(el)
  if (!m) {
    m = new Map()
    memo.set(el, m)
  }
  if (m.get('#text') === value) return
  m.set('#text', value)
  el.textContent = value
}

function node(parent: Element, cls: string, pos?: Pt, content?: string, size?: Pt): HTMLElement {
  const el = document.createElement('div')
  el.className = cls
  if (pos) {
    el.style.left = `${pos[0]}px`
    el.style.top = `${pos[1]}px`
  }
  if (size) {
    el.style.width = `${size[0]}px`
    el.style.height = `${size[1]}px`
  }
  if (content !== undefined) el.textContent = content
  parent.append(el)
  return el
}

function arc(a: Pt, b: Pt, k: number, bend: number): Pt {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const cx = (a[0] + b[0]) / 2 - dy * bend
  const cy = (a[1] + b[1]) / 2 + dx * bend
  const u = 1 - k
  return [
    u * u * a[0] + 2 * u * k * cx + k * k * b[0],
    u * u * a[1] + 2 * u * k * cy + k * k * b[1],
  ]
}

interface Move {
  at: number
  dur: number
  to: Pt
  bend: number
  path?: (p: number) => Pt
}

const ARROW = 'M1.5 1.5v16.2l4.3-4.1 2.9 6.6 3-1.3-2.9-6.5h6z'

function cursor(parent: Element, kind: 'you' | 'agent', name: string, start: Pt) {
  const el = node(parent, `s-cursor s-cursor-${kind}`)
  const ring = node(el, 's-ring')
  const fill = kind === 'you' ? '#3b82f6' : '#c6f135'
  const stroke = kind === 'you' ? '#ffffff' : '#1a2200'
  el.insertAdjacentHTML(
    'beforeend',
    `<svg viewBox="0 0 18 22"><path d="${ARROW}" fill="${fill}" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round"/></svg>`,
  )
  node(el, 's-tag', undefined, name)
  const moves: Move[] = []
  const clicks: number[] = []
  let shown: Pt = [0, 0]

  const pos = (t: number): Pt => {
    let cur = start
    for (const m of moves) {
      if (t < m.at) break
      const end = m.path ? m.path(1) : m.to
      if (t < m.at + m.dur) {
        const p = (t - m.at) / m.dur
        return m.path ? m.path(p) : arc(cur, end, ease(p), m.bend)
      }
      cur = end
    }
    return cur
  }
  const add = (move: Move) => {
    moves.push(move)
    moves.sort((a, b) => a.at - b.at)
  }

  return {
    show(from: number, to: number) {
      shown = [from, to]
    },
    move(at: number, dur: number, to: Pt, bend = 0.12) {
      add({ at, dur, to, bend })
    },
    follow(at: number, dur: number, path: (p: number) => Pt) {
      add({ at, dur, to: path(1), bend: 0, path })
    },
    click(...at: number[]) {
      clicks.push(...at)
    },
    render(t: number, scale: number) {
      const [x, y] = pos(t)
      const vis = Math.min(prog(t, shown[0], 0.3), 1 - prog(t, shown[1] - 0.3, 0.3))
      css(el, 'opacity', vis)
      css(el, 'transform', `translate(${r2(x)}px,${r2(y)}px) scale(${r2(scale)})`)
      let k = -1
      for (const c of clicks) if (t >= c && t < c + 0.45) k = (t - c) / 0.45
      css(ring, 'opacity', k < 0 ? 0 : 0.7 * (1 - k))
      css(ring, 'transform', `scale(${k < 0 ? 0.4 : 0.4 + ease(k) * 1.2})`)
    },
  }
}

export function createScene(root: HTMLElement, frame: Frame = 'opencode') {
  const term = frame === 'terminal'
  const pick = <T>(opencode: T, terminal: T) => (term ? terminal : opencode)
  const W = pick(1220, 1280)
  // The left pane (chat or terminal) and where the Studio starts
  const LEFT_W = pick(300, 340)
  const STUDIO_X = pick(300, 360)
  const OX = STUDIO_X + 20
  const cs = (x: number, y: number): Pt => [OX + C.x + x, OY + C.y + y]
  const hs = (x: number, y: number): Pt => [OX + HB.x + x, OY + HB.y + y]
  root.textContent = ''
  const stage = node(root, 'stage')
  stage.style.width = `${W}px`
  stage.style.height = `${H}px`
  const fx: Fx[] = []

  const appear = (el: HTMLElement, at: number, dur = 0.3, dy = 6) => {
    fx.push((s) => {
      const k = ep(s, at, dur)
      css(el, 'opacity', k)
      css(el, 'transform', `translateY(${r2((1 - k) * dy)}px)`)
    })
  }
  const pop = (el: HTMLElement, at: number, dur = 0.32) => {
    fx.push((s) => {
      const k = ep(s, at, dur)
      css(el, 'opacity', clamp01(k * 2))
      css(el, 'transform', `scale(${r2(0.82 + 0.18 * k)})`)
    })
  }
  const typeIn = (el: HTMLElement, value: string, at: number, dur: number) => {
    fx.push((s) => text(el, value.slice(0, Math.round(prog(s, at, dur) * value.length))))
  }
  // A message in the chat's flow: takes its place when it appears, so the list grows like a chat.
  const say = (el: HTMLElement, at: number) => {
    fx.push((s) => {
      const k = ep(s, at, 0.35)
      css(el, 'display', s >= at ? '' : 'none')
      css(el, 'opacity', k)
      css(el, 'transform', `translateY(${r2((1 - k) * 6)}px)`)
    })
  }

  // The windows: one OpenCode window, or a terminal and a browser side by side
  const titlebar = (parent: Element, width: number, title: string) => {
    const bar = node(parent, 's-titlebar', [0, 0], undefined, [width, 36])
    for (const x of [16, 32, 48]) node(bar, 's-light', [x, 14])
    node(bar, title.startsWith('127.') ? 's-title s-address' : 's-title', undefined, title)
  }
  const studioW = W - STUDIO_X
  let browser: HTMLElement | undefined
  let studio: HTMLElement
  if (term) {
    const shell = node(stage, 's-win s-term', [0, 0], undefined, [LEFT_W, H])
    titlebar(shell, LEFT_W, 'claude · ~/morning-roast')
    browser = node(stage, 's-win', [STUDIO_X, 0], undefined, [studioW, H])
    titlebar(browser, studioW, '127.0.0.1 · Studio')
    studio = node(browser, 's-studio', [0, 36], undefined, [studioW, H - 36])
  } else {
    const win = node(stage, 's-win', [0, 0], undefined, [W, H])
    titlebar(win, W, 'OpenCode')
    node(win, 's-chatcol', [0, 36], undefined, [LEFT_W, H - 36])
    studio = node(win, 's-studio', [STUDIO_X, 36], undefined, [studioW, H - 36])
  }
  const head = node(studio, 's-studio-head', [0, 0], undefined, [studioW, 36])
  node(head, 's-file', [16, 0], 'Main')
  node(head, 's-file-sub', [62, 0], 'Studio')
  node(head, 's-zoom', [studioW - 56, 0], '100%')
  const glow = node(studio, 's-glow', [0, 36], undefined, [studioW, H - 72])
  const canvas = node(stage, 's-canvas', [OX, OY], undefined, [880, 544])

  // The left pane: the chat, or your agent in the terminal
  const chat = node(stage, 's-chat', [0, 36], undefined, [LEFT_W, H - 36])
  node(chat, 's-chat-title', [16, 14], pick('Morning Roast landing', '~/morning-roast $ claude'))
  node(chat, 's-rule', [0, 44], undefined, [LEFT_W, 1])
  const list = node(chat, 's-msgs', [16, 58])
  list.style.width = `${LEFT_W - 32}px`
  const userMsg = (body: string, chip?: string) => {
    const el = node(list, 's-umsg')
    if (chip) node(el, 's-chip-sel', undefined, chip)
    node(el, '', undefined, body)
    return el
  }
  const rows: [HTMLElement, number, number][] = []
  const row = (label: string, from: number, to: number) => {
    const el = node(list, 's-row')
    node(el, 's-row-dot')
    node(el, '', undefined, label)
    rows.push([el, from, to])
    say(el, from)
  }
  const reply = (body: string, at: number) => say(node(list, 's-amsg', undefined, body), at)

  const pill = node(chat, 's-pill', [16, 508])
  const pillDot = document.createElement('span')
  pillDot.className = 's-pill-dot'
  const pillText = document.createElement('span')
  pill.append(pillDot, pillText)
  if (term) pill.style.display = 'none'

  const composer = node(chat, 's-composer', [16, 540], undefined, [LEFT_W - 32, 82])
  const compFlow = node(composer, 'flow s-comp-flow')
  const compChip = node(compFlow, 's-chip-sel', undefined, '<button> in Home')
  const compText = node(compFlow, 's-comp-text')
  const send = node(composer, 's-send', [LEFT_W - 66, 50], '↑')
  if (term) send.style.display = 'none'
  // Stage coordinates of the composer's text and its send button, for your cursor
  const SEND: Pt = [16 + LEFT_W - 66 + 12, 36 + 540 + 50 + 12]
  const INPUT: Pt = [pick(120, 110), pick(624, 600)]

  // The canvas: artboards appear as placeholders first ("Creating Components"), like the Studio
  const board = (rect: typeof C, name: string, at: number) => {
    const ph = node(canvas, 's-ph', [rect.x, rect.y], undefined, [rect.w, rect.h])
    node(ph, '', undefined, `Creating ${name}`)
    fx.push((s) => css(ph, 'opacity', Math.min(ep(s, at, 0.25), 1 - prog(s, at + 0.95, 0.3))))
    const label = node(canvas, 's-label', [rect.x, rect.y - 20], name)
    const page = node(canvas, 's-board', [rect.x, rect.y], undefined, [rect.w, rect.h])
    appear(label, at + 0.9, 0.3, 0)
    fx.push((s) => {
      const k = ep(s, at + 0.9, 0.4)
      css(page, 'opacity', k)
      css(page, 'transform', `scale(${r2(0.985 + 0.015 * k)})`)
    })
    return page
  }

  const agent = cursor(stage, 'agent', 'Agent', [W - 120, 720])
  const you = cursor(stage, 'you', 'You', pick<Pt>([150, 700], [200, 640]))

  // 0. You ask in the chat, or type it to your agent in the terminal
  const FIRST = 'Design a landing page for Morning Roast. Start with the components.'
  const tSend1 = -0.25
  if (!term) {
    you.move(-PRE + 0.15, 0.5, [92, 598], -0.1)
    you.click(-PRE + 0.68)
    you.move(tSend1 - 0.4, 0.32, SEND, 0.08)
    you.click(tSend1 - 0.05)
    you.move(tSend1 + 0.3, 0.6, [236, 520], 0.1)
  }
  say(userMsg(FIRST), tSend1)

  // A. The agent builds the Components artboard
  const lib = board(C, 'Components', 0.55)
  agent.move(0.3, 0.85, cs(170, 210), 0.18)
  const statuses: [number, string][] = [[0.3, 'Creating Components']]
  // The browser opens on the Studio by itself after the agent's first canvas_create
  const tOpen = 0.2
  if (term) reply('⎿  Opened the Studio in your browser', tOpen + 0.1)

  const colors = node(lib, 's-sec', [24, 18], 'Colors')
  appear(colors, 1.8)
  const swatches = ['#1C1917', '#57534E', '#C2410C', '#F6E3B8', '#EFE6D8']
  swatches.forEach((hex, i) => {
    const at = 1.9 + i * 0.42
    const x = 24 + i * 61
    const sw = node(lib, 's-sw', [x, 38])
    sw.style.background = hex
    const label = node(lib, 's-hex', [x, 94])
    agent.move(at, 0.34, cs(x + 26, 64), 0.08)
    agent.click(at + 0.34)
    pop(sw, at + 0.32)
    typeIn(label, hex, at + 0.4, 0.26)
  })

  const typeLabel = node(lib, 's-sec', [24, 124], 'Type')
  appear(typeLabel, 4.0)
  const typeRow = node(lib, 's-type', [24, 140], undefined, [292, 50])
  const typeNums = node(lib, 's-type-n', [24, 198])
  const sizes = [48, 32, 20, 15]
  const widths = [56, 44, 32, 28]
  let tx = 24
  sizes.forEach((size, j) => {
    const w = widths[j] ?? 30
    const at = 4.1 + j * 0.38
    const sample = document.createElement('span')
    sample.textContent = 'Aa'
    sample.style.fontSize = `${size}px`
    sample.style.width = `${w}px`
    typeRow.append(sample)
    const num = document.createElement('span')
    num.textContent = String(size)
    num.style.width = `${w}px`
    typeNums.append(num)
    agent.move(at, 0.3, cs(tx + w / 2, 176), 0.08)
    agent.click(at + 0.3)
    pop(sample, at + 0.28)
    appear(num, at + 0.36, 0.25, 3)
    tx += w + 16
  })

  // Components are drawn: the agent drags a box, the box fills, the details settle.
  const drawBox = (x: number, y: number, w: number, h: number, at: number, dur: number) => {
    const box = node(lib, 's-outline', [x, y])
    agent.move(at - 0.44, 0.42, cs(x, y), 0.1)
    agent.click(at - 0.02)
    agent.follow(at, dur, (p) => {
      const k = ease(p)
      return cs(x + w * k, y + h * k)
    })
    fx.push((s) => {
      const k = ep(s, at, dur)
      css(box, 'width', `${r2(w * k)}px`)
      css(box, 'height', `${r2(h * k)}px`)
      css(box, 'opacity', Math.min(prog(s, at - 0.02, 0.05), 1 - prog(s, at + dur + 0.15, 0.3)))
    })
  }
  const chip = (name: string, pos: Pt, at: number) => {
    appear(node(lib, 's-chip', pos, `data-component="${name}"`), at, 0.3, 3)
  }

  const makeButton = (parent: Element, pos: Pt) => {
    const el = node(parent, 's-btn', pos, undefined, [120, 40])
    const label = document.createElement('span')
    el.append(label)
    return { el, label }
  }
  const makeBadge = (parent: Element, pos: Pt) => node(parent, 's-badge', pos, 'New roast')
  const makeInput = (parent: Element, pos: Pt) => {
    const el = node(parent, 's-input', pos, undefined, [188, 40])
    const ph = node(el, '', undefined, 'Email address')
    return { el, ph }
  }
  const makeCard = (
    parent: Element,
    pos: Pt,
    title: string,
    meta: string,
    price: string,
    tone: string,
  ) => {
    const el = node(parent, 's-card', pos)
    const img = node(el, 's-card-img')
    img.style.background = tone
    const parts = [
      img,
      node(el, 's-card-t', undefined, title),
      node(el, 's-card-m', undefined, meta),
      node(el, 's-card-p', undefined, price),
      node(el, 's-card-a', undefined, 'Add'),
    ]
    return { el, parts }
  }

  const tB = 6.3
  drawBox(24, 248, 120, 40, tB, 0.5)
  const libBtn = makeButton(lib, [24, 248])
  fx.push((s) => {
    css(libBtn.el, 'opacity', ep(s, tB + 0.5, 0.25))
    css(libBtn.el, 'border-radius', `${r2(8 * ep(s, tB + 0.6, 0.35))}px`)
  })
  typeIn(libBtn.label, 'Get updates', tB + 0.75, 0.4)
  chip('Button', [24, 232], tB + 1.05)

  const tG = 8.1
  agent.move(tG, 0.4, cs(204, 266), 0.1)
  agent.click(tG + 0.42)
  const libBadge = makeBadge(lib, [176, 256])
  pop(libBadge, tG + 0.4)
  chip('Badge', [176, 232], tG + 0.6)

  const tI = 9.4
  drawBox(24, 320, 188, 40, tI, 0.5)
  const libInput = makeInput(lib, [24, 320])
  appear(libInput.el, tI + 0.5, 0.25, 0)
  typeIn(libInput.ph, 'Email address', tI + 0.7, 0.42)
  chip('Input', [24, 304], tI + 0.95)

  const tC = 11.05
  drawBox(24, 392, 218, 100, tC, 0.55)
  const libCard = makeCard(
    lib,
    [24, 392],
    'Ethiopia Guji',
    'Floral, bright · 250 g',
    '$18',
    '#E9DCC6',
  )
  appear(libCard.el, tC + 0.55, 0.25, 0)
  libCard.parts.forEach((part, i) => {
    appear(part, tC + 0.7 + i * 0.08, 0.3, 4)
  })
  chip('Card', [24, 376], tC + 1.1)

  // B. The agent creates Home and places the components on it
  const tH = 12.75
  statuses.push([tH, 'Creating Home'])
  row(pick('Creating Components', 'canvas_create  Components'), 0.3, tH)
  agent.move(tH, 0.75, hs(250, 250), 0.14)
  const home = board(HB, 'Home', tH + 0.2)
  const ready = tH + 1.6

  const brand = node(home, 's-brand', [24, 20], 'Morning Roast')
  const links = node(home, 's-links', [334, 25], 'Menu Visit Order')
  links.style.left = 'auto'
  links.style.right = '24px'
  const rule = node(home, 's-rule-b', [0, 56], undefined, [500, 1])
  appear(brand, ready, 0.35, 4)
  appear(links, ready + 0.05, 0.35, 4)
  appear(rule, ready + 0.05, 0.35, 0)

  const OLD_HEAD = 'Small batch coffee,\nroasted at dawn'
  const NEW_HEAD = 'Fresh every morning,\nfrom farms we visit'
  const headEl = node(home, 's-h1', [24, 114], undefined, [430, 88])
  const headText = document.createElement('span')
  headText.className = 's-hl'
  const caret = document.createElement('span')
  caret.className = 's-caret'
  headEl.append(headText, caret)
  appear(headEl, ready + 0.2, 0.45, 8)

  const para = node(
    home,
    's-p',
    [24, 214],
    'Single-origin beans, roasted in small batches and sold the same week.',
    [300, 44],
  )
  appear(para, ready + 0.4, 0.4, 6)
  const rule2 = node(home, 's-rule-b', [0, 470], undefined, [500, 1])
  const foot = node(home, 's-foot', [24, 486], 'Open daily, 7 am to 3 pm')
  appear(rule2, ready + 0.5, 0.35, 0)
  appear(foot, ready + 0.5, 0.35, 0)

  const fly = (el: HTMLElement, src: Pt, dst: Pt, grab: Pt, at: number) => {
    agent.move(at, 0.45, [src[0] + grab[0], src[1] + grab[1]], 0.1)
    agent.click(at + 0.47)
    const t0 = at + 0.5
    const dur = 0.8
    const place = (p: number): Pt => {
      const k = ease(p)
      const lift = Math.sin(Math.PI * k) * 26
      return [lerp(src[0], dst[0], k), lerp(src[1], dst[1], k) - lift]
    }
    agent.follow(t0, dur, (p) => {
      const [x, y] = place(p)
      return [x + grab[0], y + grab[1]]
    })
    fx.push((s) => {
      const p = prog(s, t0, dur)
      const [x, y] = place(p)
      const lifted = Math.sin(Math.PI * ease(p))
      css(el, 'opacity', s >= at + 0.47 ? 1 : 0)
      css(el, 'transform', `translate(${r2(x - dst[0])}px,${r2(y - dst[1])}px)`)
      css(
        el,
        'filter',
        lifted > 0.01
          ? `drop-shadow(0 ${r2(10 * lifted)}px ${r2(14 * lifted)}px rgb(0 0 0 / .28))`
          : 'none',
      )
    })
  }

  const homeBadge = makeBadge(home, [24, 78])
  const homeInput = makeInput(home, [24, 272])
  const homeBtn = makeButton(home, [224, 272])
  homeBtn.el.style.borderRadius = '8px'
  const card1 = makeCard(
    home,
    [24, 344],
    'Ethiopia Guji',
    'Floral, bright · 250 g',
    '$18',
    '#E9DCC6',
  )
  const card2 = makeCard(
    home,
    [258, 344],
    'Colombia Huila',
    'Cocoa, round · 250 g',
    '$16',
    '#DCC9AE',
  )

  const tF = ready + 0.75
  fly(homeBadge, cs(176, 256), hs(24, 78), [34, 12], tF)
  fly(homeInput.el, cs(24, 320), hs(24, 272), [64, 20], tF + 1.25)
  fly(homeBtn.el, cs(24, 248), hs(224, 272), [62, 20], tF + 2.5)
  fly(card1.el, cs(24, 392), hs(24, 344), [110, 50], tF + 3.75)
  fly(card2.el, cs(24, 392), hs(258, 344), [110, 50], tF + 5.0)
  const done = tF + 6.35
  row(pick('Creating Home', 'canvas_create  Home'), tH, done)
  reply(
    'Components and Home are on the canvas. Home reuses the Badge, Input, Button and Card.',
    done + 0.2,
  )
  agent.move(done, 0.8, hs(330, 452), 0.16)

  // C. You rewrite the heading by hand, then point at the button with Chat
  const tY = done + 0.5
  you.move(tY, 1.1, hs(270, 150), -0.1)
  const tSel = tY + 1.15
  you.click(tSel)
  const selBox = (pos: Pt, size: Pt, tag: string) => {
    const el = node(stage, 's-sel', pos, undefined, size)
    for (const [hx, hy] of [
      [-5, -5],
      [size[0] - 6, -5],
      [-5, size[1] - 6],
      [size[0] - 6, size[1] - 6],
    ] as const)
      node(el, 's-handle', [hx - 1.5, hy - 1.5])
    node(el, 's-sel-tag', undefined, tag)
    return el
  }
  const sel = selBox(hs(18, 108), [442, 100], 'h1')
  const tDbl = tSel + 0.55
  you.click(tDbl, tDbl + 0.16)
  const tType = tDbl + 0.6
  const typeDur = 1.5
  const tEditEnd = tType + typeDur + 0.45
  fx.push((s) => {
    css(sel, 'opacity', Math.min(ep(s, tSel + 0.02, 0.15), 1 - prog(s, tEditEnd + 0.1, 0.25)))
    if (s < tType) {
      text(headText, OLD_HEAD)
      css(headText, 'background', s >= tDbl + 0.2 ? 'rgb(59 130 246 / .22)' : 'transparent')
    } else {
      text(headText, NEW_HEAD.slice(0, Math.round(prog(s, tType, typeDur) * NEW_HEAD.length)))
      css(headText, 'background', 'transparent')
    }
    const editing = s >= tDbl + 0.2 && s < tEditEnd
    const blink = s < tType + typeDur || Math.floor((s - tType - typeDur) * 3.2) % 2 === 0
    css(caret, 'opacity', editing && blink && s >= tType ? 1 : 0)
  })

  // Your pen sketch on Home (P in the Studio): a ring around the button, a note and an arrow.
  // The agent reads it with canvas_describe as instructions on what lies under it.
  const drawSketch = (at: number) => {
    const svgNS = 'http://www.w3.org/2000/svg'
    const pen = document.createElementNS(svgNS, 'svg')
    pen.setAttribute('class', 's-pen')
    pen.setAttribute('viewBox', `0 0 ${HB.w} ${HB.h}`)
    pen.setAttribute('width', String(HB.w))
    pen.setAttribute('height', String(HB.h))
    pen.style.left = '0'
    pen.style.top = '0'
    home.append(pen)
    const stroke = (d: string) => {
      const path = document.createElementNS(svgNS, 'path')
      path.setAttribute('d', d)
      pen.append(path)
      return path
    }
    const ring = (p: number): Pt => {
      const a = 2.75 - p * Math.PI * 2 * 1.07
      const r = 1 + 0.035 * Math.sin(3 * a + 1) + 0.04 * p
      const x = Math.cos(a) * 82 * r
      const y = Math.sin(a) * 31 * r
      const tilt = -0.06
      return [
        284 + x * Math.cos(tilt) - y * Math.sin(tilt),
        292 + x * Math.sin(tilt) + y * Math.cos(tilt),
      ]
    }
    const ringPath = stroke(
      Array.from({ length: 81 }, (_, i) => ring(i / 80))
        .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`)
        .join(''),
    )
    const A0: Pt = [416, 266]
    const A1: Pt = [410, 292]
    const A2: Pt = [370, 291]
    const arrowAt = (p: number): Pt => {
      const u = 1 - p
      return [
        u * u * A0[0] + 2 * u * p * A1[0] + p * p * A2[0],
        u * u * A0[1] + 2 * u * p * A1[1] + p * p * A2[1],
      ]
    }
    const arrowPath = stroke(`M${A0[0]} ${A0[1]}Q${A1[0]} ${A1[1]} ${A2[0]} ${A2[1]}`)
    const dir = Math.atan2(A2[1] - A1[1], A2[0] - A1[0])
    const wing = (k: number) =>
      `${(A2[0] - Math.cos(dir + k) * 10).toFixed(1)} ${(A2[1] - Math.sin(dir + k) * 10).toFixed(1)}`
    const headPath = stroke(`M${wing(0.5)}L${A2[0]} ${A2[1]}L${wing(-0.5)}`)
    const notes = [
      node(home, 's-note', [380, 214], 'darker +'),
      node(home, 's-note', [380, 238], 'Join the list'),
    ]
    const toHome = (p: Pt): Pt => hs(p[0], p[1])
    you.move(at, 0.6, toHome(ring(0)), 0.12)
    const tRing = at + 0.7
    you.click(tRing - 0.02)
    you.follow(tRing, 1.1, (p) => toHome(ring(steady(p))))
    const tNote = tRing + 1.25
    you.move(tNote - 0.25, 0.25, hs(380, 232), 0.05)
    you.follow(tNote, 0.45, (p) => hs(380 + 64 * p, 232))
    you.move(tNote + 0.45, 0.2, hs(380, 256), 0.05)
    you.follow(tNote + 0.65, 0.6, (p) => hs(380 + 100 * p, 256))
    const tArrow = tNote + 1.55
    you.move(tArrow - 0.25, 0.25, toHome(A0), 0.05)
    you.follow(tArrow, 0.35, (p) => toHome(arrowAt(steady(p))))
    const draw = (path: SVGPathElement, from: number, dur: number) => {
      const len = path.getTotalLength() + 1
      path.style.strokeDasharray = `${len}`
      fx.push((s) => {
        const k = prog(s, from, dur)
        css(path, 'opacity', k > 0 ? 1 : 0)
        css(path, 'stroke-dashoffset', r2(len * (1 - steady(k))))
      })
    }
    draw(ringPath, tRing, 1.1)
    draw(arrowPath, tArrow, 0.35)
    draw(headPath, tArrow + 0.33, 0.16)
    const reveal = (el: HTMLElement, from: number, dur: number) => {
      fx.push((s) =>
        css(el, 'clip-path', `inset(-6px ${r2(100 - prog(s, from, dur) * 100)}% -6px 0)`),
      )
    }
    const [n1, n2] = notes
    if (n1) reveal(n1, tNote, 0.45)
    if (n2) reveal(n2, tNote + 0.65, 0.6)
    return { pen, notes, done: tArrow + 0.7 }
  }

  // Then you point at the button: Chat on the element in OpenCode, a pen sketch in the Studio
  let tSend = 0
  let tPick = Number.POSITIVE_INFINITY
  let tChat = Number.POSITIVE_INFINITY
  let tType2 = 0
  let selBtn: HTMLElement | undefined
  let bubble: HTMLElement | undefined
  let chatBtn: HTMLElement | undefined
  let sketch: { pen: SVGSVGElement; notes: HTMLElement[] } | undefined
  const SECOND = pick(
    'Make it darker and say “Join the list”',
    'Do what my sketch on the button says',
  )
  if (!term) {
    const tBtn = tEditEnd + 0.2
    you.move(tBtn, 0.6, hs(300, 300), 0.1)
    tPick = tBtn + 0.62
    you.click(tPick)
    selBtn = selBox(hs(220, 268), [128, 48], 'button')
    bubble = node(stage, 's-bubble', hs(220, 226))
    chatBtn = document.createElement('span')
    chatBtn.className = 's-bubble-chat'
    chatBtn.textContent = 'Chat'
    bubble.append(chatBtn)
    you.move(tBtn + 1.0, 0.4, hs(246, 240), 0.08)
    tChat = tBtn + 1.45
    you.click(tChat)
    you.move(tChat + 0.2, 0.7, INPUT, -0.12)
    you.click(tChat + 0.92)
    tType2 = tChat + 1.0
    you.move(tType2 + 1.3, 0.3, SEND, 0.08)
    tSend = tType2 + 1.65
    you.click(tSend - 0.05)
    you.move(tSend + 0.3, 0.6, [236, 520], 0.1)
  } else {
    const drawn = drawSketch(tEditEnd + 0.15)
    sketch = drawn
    you.move(drawn.done, 0.8, INPUT, 0.12)
    you.click(drawn.done + 0.82)
    tType2 = drawn.done + 0.9
    tSend = tType2 + 1.4
    you.move(tSend + 0.2, 0.6, [250, 520], 0.1)
  }
  say(userMsg(SECOND, term ? undefined : '<button> in Home'), tSend)

  // D. The agent looks at Home and changes the button
  const tA = tSend + 0.4
  statuses.push([tA, 'Looking at Home'])
  agent.move(tA + 0.1, 0.8, hs(306, 304), 0.12)
  const tEdit = tA + 1.15
  statuses.push([tEdit, 'Editing the button'])
  row(pick('Looking at Home', 'canvas_describe  home'), tA, tEdit)
  agent.click(tEdit + 0.1)
  const from = [0xc2, 0x41, 0x0c]
  const to = [0x1c, 0x19, 0x17]
  fx.push((s) => {
    const k = ep(s, tEdit + 0.2, 0.45)
    const rgb = from.map((c, i) => Math.round(lerp(c, to[i] ?? c, k)))
    css(homeBtn.el, 'background', `rgb(${rgb.join(' ')})`)
    const OLD = 'Get updates'
    const NEW = 'Join the list'
    if (s < tEdit + 0.3) text(homeBtn.label, OLD)
    else if (s < tEdit + 0.5)
      text(homeBtn.label, OLD.slice(0, Math.round((1 - prog(s, tEdit + 0.3, 0.2)) * OLD.length)))
    else text(homeBtn.label, NEW.slice(0, Math.round(prog(s, tEdit + 0.5, 0.4) * NEW.length)))
  })
  const tToast = tEdit + 0.9
  row(pick('Editing the button', 'canvas_apply  home · 3 operations'), tEdit, tToast)
  reply(
    pick(
      'Edited Home: the button is darker and says “Join the list”.',
      'Done: the button is darker and says “Join the list”, and your sketch is gone.',
    ),
    tToast + 0.3,
  )
  if (sketch) {
    const { pen, notes } = sketch
    const tClean = tEdit + 0.6
    fx.push((s) => css(pen, 'opacity', 1 - prog(s, tClean, 0.4)))
    for (const el of notes) fx.push((s) => css(el, 'opacity', 1 - prog(s, tClean, 0.4)))
  }
  agent.move(tToast + 0.8, 0.8, hs(384, 302), 0.14)
  const toast = node(stage, 's-toast', hs(340, 477))
  toast.innerHTML = '<i></i>applied <b>· 9c41e0 → 3fa7d2</b>'

  const END = tToast + 4.2
  const working: Pt[] = [
    [0.3, done],
    [tA, tToast],
  ]
  const isWorking = (s: number) => working.some(([a, b]) => s >= a && s < b)
  const selected = (s: number) => s >= tPick && s < tEdit + 0.4

  fx.push((s) => {
    // Your two selections and the element bar
    if (selBtn && bubble && chatBtn) {
      css(selBtn, 'opacity', Math.min(ep(s, tPick + 0.02, 0.15), 1 - prog(s, tEdit + 0.1, 0.3)))
      css(bubble, 'opacity', Math.min(ep(s, tPick + 0.1, 0.25), 1 - prog(s, tChat + 0.35, 0.25)))
      css(chatBtn, 'background', s >= tChat - 0.05 ? '#3b82f6' : 'transparent')
      css(chatBtn, 'color', s >= tChat - 0.05 ? '#fff' : '')
    }
    // The composer: the first message, then the element note and the second message
    const first = s >= -PRE + 0.75 && s < tSend1
    const second = s >= (term ? tType2 - 0.1 : tChat + 0.1) && s < tSend
    css(compChip, 'display', second && !term ? '' : 'none')
    if (first) text(compText, FIRST.slice(0, Math.round(prog(s, -PRE + 0.75, 1.2) * FIRST.length)))
    else if (second)
      text(compText, SECOND.slice(0, Math.round(prog(s, tType2, 1.2) * SECOND.length)))
    else text(compText, '')
    css(send, 'background', first || (second && s >= tType2) ? '#f4f4f5' : '#27272a')
    // Status rows: lime while running, then grey
    for (const [el, a, b] of rows) el.classList.toggle('is-on', s >= a && s < b)
    // The pill above the chat and the one on the canvas
    const busy = isWorking(s)
    let label = ''
    for (const [at, value] of statuses) if (s >= at) label = value
    text(
      pillText,
      busy ? 'Agent working' : selected(s) ? 'Canvas · Main · 1 selected' : 'Canvas · Main',
    )
    css(pillDot, 'background', busy ? '#c6f135' : '#52525b')
    css(pill, 'opacity', ep(s, 0.6, 0.3))
    css(statusPill, 'opacity', busy ? (browser ? r2(ep(s, tOpen, 0.5)) : 1) : 0)
    if (busy) text(statusText, label)
    css(glow, 'opacity', busy ? 1 : 0)
    // The browser window opens by itself after the first canvas_create, and closes with the loop
    if (browser) {
      const k = ep(s, tOpen, 0.5)
      css(browser, 'opacity', Math.min(k, 1 - prog(s, END - 1.0, 0.6)))
      css(browser, 'transform', `scale(${r2(0.96 + 0.04 * k)})`)
    }
  })

  const statusPill = node(stage, 's-status-pill', [OX + 440, 80])
  const statusDot = document.createElement('i')
  const statusText = document.createElement('span')
  const statusStop = document.createElement('b')
  statusStop.textContent = 'Stop'
  statusPill.append(statusDot, statusText, statusStop)

  agent.show(pick(0.15, tOpen + 0.45), END - 1.2)
  you.show(pick(-PRE + 0.1, done + 0.3), END - 1.2)

  // Cursors and the toast keep a readable size on screen whatever the stage's scale
  let scale = 1
  const render = (t: number) => {
    const s = t - PRE
    for (const f of fx) f(s)
    const k = ep(s, tToast, 0.35)
    const out = prog(s, END - 1.6, 0.3)
    css(toast, 'opacity', Math.min(k, 1 - out))
    css(toast, 'transform', `translate(-50%, ${r2((1 - k) * 8)}px) scale(${r2(scale)})`)
    agent.render(s, scale)
    you.render(s, scale)
    const fade = 1 - prog(s, END - 1.0, 0.6)
    css(canvas, 'opacity', fade)
    css(list, 'opacity', fade)
  }

  let compact = false
  const layout = () => {
    const width = root.clientWidth
    // Narrow screens show the Studio panel only: the left pane is left out of the frame.
    compact = width < 720
    const shownW = compact ? W - STUDIO_X : W
    const top = root.getBoundingClientRect().top + window.scrollY
    const fit = (window.innerHeight - top - 36) / H
    const s = compact ? width / shownW : Math.min(width / shownW, 1.1, Math.max(fit, 0.78))
    const screen = s < 1 ? Math.max(0.8, s) : 1
    scale = screen / s
    root.style.height = `${Math.round(H * s)}px`
    const left = compact ? -STUDIO_X * s : (width - W * s) / 2
    css(stage, 'transform', `translateX(${r2(left)}px) scale(${r2(s)})`)
    root.classList.toggle('is-compact', compact)
  }

  return { render, layout, loop: END + PRE, final: PRE + tToast + 1.6 }
}
