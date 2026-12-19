// The hero scene: the agent builds a small design system, assembles a page from it, you edit and
// sketch on the page, and the agent answers. `render(t)` draws any moment from scratch, so the
// loop, a paused frame and the reduced-motion still are all the same code.

type Pt = readonly [number, number]
type Fx = (t: number) => void

export const STAGE_W = 880
export const STAGE_H = 544
export const LOOP = 37.6
/** The composed moment shown without motion. */
export const FINAL = 35

const C = { x: 0, y: 24, w: 340, h: 520 }
const HB = { x: 380, y: 24, w: 500, h: 520 }
const cs = (x: number, y: number): Pt => [C.x + x, C.y + y]
const hs = (x: number, y: number): Pt => [HB.x + x, HB.y + y]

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
  const status = node(el, 's-status')
  const moves: Move[] = []
  const clicks: number[] = []
  const statuses: [number, string][] = []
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

  return {
    show(from: number, to: number) {
      shown = [from, to]
    },
    move(at: number, dur: number, to: Pt, bend = 0.12) {
      moves.push({ at, dur, to, bend })
      moves.sort((a, b) => a.at - b.at)
    },
    follow(at: number, dur: number, path: (p: number) => Pt) {
      moves.push({ at, dur, to: path(1), bend: 0, path })
      moves.sort((a, b) => a.at - b.at)
    },
    click(...at: number[]) {
      clicks.push(...at)
    },
    status(at: number, label: string) {
      statuses.push([at, label])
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
      let label = ''
      for (const [at, value] of statuses) if (t >= at) label = value
      if (label) text(status, label)
      css(status, 'opacity', label ? 1 : 0)
    },
  }
}

export function createScene(root: HTMLElement) {
  root.textContent = ''
  const stage = node(root, 'stage')
  const fx: Fx[] = []

  const appear = (el: HTMLElement, at: number, dur = 0.3, dy = 6) => {
    fx.push((t) => {
      const k = ep(t, at, dur)
      css(el, 'opacity', k)
      css(el, 'transform', `translateY(${r2((1 - k) * dy)}px)`)
    })
  }
  const pop = (el: HTMLElement, at: number, dur = 0.32) => {
    fx.push((t) => {
      const k = ep(t, at, dur)
      css(el, 'opacity', clamp01(k * 2))
      css(el, 'transform', `scale(${r2(0.82 + 0.18 * k)})`)
    })
  }
  const typeIn = (el: HTMLElement, value: string, at: number, dur: number) => {
    fx.push((t) => text(el, value.slice(0, Math.round(prog(t, at, dur) * value.length))))
  }
  const fadeOut = (el: HTMLElement, at: number, dur = 0.3) => {
    fx.push((t) => css(el, 'opacity', 1 - prog(t, at, dur)))
  }

  // Boards and their placeholders ("Creating Components", as the real canvas shows them)
  const board = (rect: typeof C, name: string, at: number) => {
    const ph = node(stage, 's-ph', [rect.x, rect.y], undefined, [rect.w, rect.h])
    node(ph, '', undefined, `Creating ${name}`)
    fx.push((t) => css(ph, 'opacity', Math.min(ep(t, at, 0.25), 1 - prog(t, at + 0.95, 0.3))))
    const label = node(stage, 's-label', [rect.x, rect.y - 20], name)
    const page = node(stage, 's-board', [rect.x, rect.y], undefined, [rect.w, rect.h])
    appear(label, at + 0.9, 0.3, 0)
    fx.push((t) => {
      const k = ep(t, at + 0.9, 0.4)
      css(page, 'opacity', k)
      css(page, 'transform', `scale(${r2(0.985 + 0.015 * k)})`)
    })
    return page
  }

  const agent = cursor(stage, 'agent', 'Agent', [720, 560])
  const you = cursor(stage, 'you', 'You', [250, 600])

  // A. The agent builds the Components artboard
  const lib = board(C, 'Components', 0.55)
  agent.show(0.15, LOOP - 1.2)
  agent.status(0.3, 'Creating Components')
  agent.move(0.3, 0.85, cs(170, 210), 0.18)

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
    fx.push((t) => {
      const k = ep(t, at, dur)
      css(box, 'width', `${r2(w * k)}px`)
      css(box, 'height', `${r2(h * k)}px`)
      css(box, 'opacity', Math.min(prog(t, at - 0.02, 0.05), 1 - prog(t, at + dur + 0.15, 0.3)))
    })
  }
  const chip = (name: string, pos: Pt, at: number) => {
    const el = node(lib, 's-chip', pos, `data-component="${name}"`)
    appear(el, at, 0.3, 3)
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

  // Button
  const tB = 6.3
  drawBox(24, 248, 120, 40, tB, 0.5)
  const libBtn = makeButton(lib, [24, 248])
  fx.push((t) => {
    css(libBtn.el, 'opacity', ep(t, tB + 0.5, 0.25))
    css(libBtn.el, 'border-radius', `${r2(8 * ep(t, tB + 0.6, 0.35))}px`)
  })
  typeIn(libBtn.label, 'Get updates', tB + 0.75, 0.4)
  chip('Button', [24, 232], tB + 1.05)

  // Badge
  const tG = 8.1
  agent.move(tG, 0.4, cs(204, 266), 0.1)
  agent.click(tG + 0.42)
  const libBadge = makeBadge(lib, [176, 256])
  pop(libBadge, tG + 0.4)
  chip('Badge', [176, 232], tG + 0.6)

  // Input
  const tI = 9.4
  drawBox(24, 320, 188, 40, tI, 0.5)
  const libInput = makeInput(lib, [24, 320])
  appear(libInput.el, tI + 0.5, 0.25, 0)
  typeIn(libInput.ph, 'Email address', tI + 0.7, 0.42)
  chip('Input', [24, 304], tI + 0.95)

  // Card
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
  agent.status(tH, 'Creating Home')
  agent.move(tH, 0.75, hs(250, 250), 0.14)
  const home = board(HB, 'Home', tH + 0.2)
  const ready = tH + 1.6

  const brand = node(home, 's-brand', [24, 20], 'Morning Roast')
  const links = node(home, 's-links', [334, 25], 'Menu Visit Order')
  links.style.left = 'auto'
  links.style.right = '24px'
  const rule = node(home, 's-rule', [0, 56], undefined, [500, 1])
  appear(brand, ready, 0.35, 4)
  appear(links, ready + 0.05, 0.35, 4)
  appear(rule, ready + 0.05, 0.35, 0)

  const OLD_HEAD = 'Small batch coffee,\nroasted at dawn'
  const NEW_HEAD = 'Fresh every morning,\nfrom farms we visit'
  const head = node(home, 's-h1', [24, 114], undefined, [430, 88])
  const headText = document.createElement('span')
  headText.className = 's-hl'
  const caret = document.createElement('span')
  caret.className = 's-caret'
  head.append(headText, caret)
  appear(head, ready + 0.2, 0.45, 8)

  const para = node(
    home,
    's-p',
    [24, 214],
    'Single-origin beans, roasted in small batches and sold the same week.',
    [300, 44],
  )
  appear(para, ready + 0.4, 0.4, 6)
  const rule2 = node(home, 's-rule', [0, 470], undefined, [500, 1])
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
    fx.push((t) => {
      const p = prog(t, t0, dur)
      const [x, y] = place(p)
      const lifted = Math.sin(Math.PI * ease(p))
      css(el, 'opacity', t >= at + 0.47 ? 1 : 0)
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
  agent.status(done, '')
  agent.move(done, 0.8, hs(330, 452), 0.16)

  // C. You select the heading, rewrite it, then sketch on the button
  const tY = done + 0.5
  you.show(tY, LOOP - 1.2)
  you.move(tY, 0.9, hs(270, 150), -0.14)
  const tSel = tY + 0.95
  you.click(tSel)
  const sel = node(stage, 's-sel', hs(18, 108), undefined, [442, 100])
  for (const [hx, hy] of [
    [-5, -5],
    [436, -5],
    [-5, 94],
    [436, 94],
  ] as const)
    node(sel, 's-handle', [hx - 1.5, hy - 1.5])
  node(sel, 's-sel-tag', undefined, 'h1')
  const tDbl = tSel + 0.55
  you.click(tDbl, tDbl + 0.16)
  const tType = tDbl + 0.6
  const typeDur = 1.5
  const tEditEnd = tType + typeDur + 0.45
  fx.push((t) => {
    css(sel, 'opacity', Math.min(ep(t, tSel + 0.02, 0.15), 1 - prog(t, tEditEnd + 0.1, 0.25)))
    if (t < tType) {
      text(headText, OLD_HEAD)
      css(headText, 'background', t >= tDbl + 0.2 ? 'rgb(59 130 246 / .22)' : 'transparent')
    } else {
      text(headText, NEW_HEAD.slice(0, Math.round(prog(t, tType, typeDur) * NEW_HEAD.length)))
      css(headText, 'background', 'transparent')
    }
    const editing = t >= tDbl + 0.2 && t < tEditEnd
    const blink = t < tType + typeDur || Math.floor((t - tType - typeDur) * 3.2) % 2 === 0
    css(caret, 'opacity', editing && blink && t >= tType ? 1 : 0)
  })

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
  const ringPts = Array.from({ length: 81 }, (_, i) => ring(i / 80))
  const ringPath = stroke(
    ringPts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(''),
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
  const wing = (s: number) =>
    `${(A2[0] - Math.cos(dir + s) * 10).toFixed(1)} ${(A2[1] - Math.sin(dir + s) * 10).toFixed(1)}`
  const headPath = stroke(`M${wing(0.5)}L${A2[0]} ${A2[1]}L${wing(-0.5)}`)

  const notes: [string, Pt, number][] = [
    ['darker +', [380, 214], 64],
    ['Join the list', [380, 238], 100],
  ]
  const noteEls = notes.map(([value, pos]) => node(home, 's-note', pos, value))

  const toHome = (p: Pt): Pt => hs(p[0], p[1])
  const tPen = tEditEnd + 0.15
  you.move(tPen, 0.6, toHome(ring(0)), 0.12)
  const tRing = tPen + 0.7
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
  const tAway = tArrow + 0.7
  you.move(tAway, 0.7, cs(262, 436), -0.12)

  const draw = (path: SVGPathElement, at: number, dur: number) => {
    const len = path.getTotalLength() + 1
    path.style.strokeDasharray = `${len}`
    fx.push((t) => {
      const k = prog(t, at, dur)
      css(path, 'opacity', k > 0 ? 1 : 0)
      css(path, 'stroke-dashoffset', r2(len * (1 - steady(k))))
    })
  }
  draw(ringPath, tRing, 1.1)
  draw(arrowPath, tArrow, 0.35)
  draw(headPath, tArrow + 0.33, 0.16)
  const reveal = (el: HTMLElement, at: number, dur: number) => {
    fx.push((t) => css(el, 'clip-path', `inset(-6px ${r2(100 - prog(t, at, dur) * 100)}% -6px 0)`))
  }
  const [note1, note2] = noteEls
  if (note1) reveal(note1, tNote, 0.45)
  if (note2) reveal(note2, tNote + 0.65, 0.6)

  // D. The agent answers: reads the page, changes the button, removes the sketch
  const tA = tAway + 0.3
  agent.status(tA, 'Looking at Home')
  agent.move(tA + 0.1, 0.8, hs(306, 304), 0.12)
  const tEdit = tA + 1.15
  agent.status(tEdit, 'Editing the button (+1)')
  agent.click(tEdit + 0.1)
  const from = [0xc2, 0x41, 0x0c]
  const to = [0x1c, 0x19, 0x17]
  fx.push((t) => {
    const k = ep(t, tEdit + 0.2, 0.45)
    const rgb = from.map((c, i) => Math.round(lerp(c, to[i] ?? c, k)))
    css(homeBtn.el, 'background', `rgb(${rgb.join(' ')})`)
    const OLD = 'Get updates'
    const NEW = 'Join the list'
    if (t < tEdit + 0.3) text(homeBtn.label, OLD)
    else if (t < tEdit + 0.5)
      text(homeBtn.label, OLD.slice(0, Math.round((1 - prog(t, tEdit + 0.3, 0.2)) * OLD.length)))
    else text(homeBtn.label, NEW.slice(0, Math.round(prog(t, tEdit + 0.5, 0.4) * NEW.length)))
  })
  const tClean = tEdit + 0.95
  fx.push((t) => css(pen, 'opacity', 1 - prog(t, tClean, 0.4)))
  for (const el of noteEls) fadeOut(el, tClean, 0.4)

  const toast = node(stage, 's-toast', hs(340, 477))
  toast.innerHTML = '<i></i>applied <b>· 9c41e0 → 3fa7d2</b>'
  const tToast = tClean + 0.2
  agent.status(tToast + 0.6, '')
  agent.move(tToast + 0.8, 0.8, hs(384, 302), 0.14)

  // Cursors and the toast keep a readable size on screen whatever the stage's scale
  let scale = 1
  const render = (t: number) => {
    for (const f of fx) f(t)
    const k = ep(t, tToast, 0.35)
    const out = prog(t, LOOP - 1.6, 0.3)
    css(toast, 'opacity', Math.min(k, 1 - out))
    css(toast, 'transform', `translate(-50%, ${r2((1 - k) * 8)}px) scale(${r2(scale)})`)
    agent.render(t, scale)
    you.render(t, scale)
    css(stage, 'opacity', 1 - prog(t, LOOP - 1.0, 0.6))
  }

  const layout = () => {
    const width = root.clientWidth
    // As large as the width allows, but the whole scene in the first screen when it can be.
    const top = root.getBoundingClientRect().top + window.scrollY
    const fit = (window.innerHeight - top - 36) / STAGE_H
    const s = Math.min(width / STAGE_W, 1.15, Math.max(fit, 0.85))
    const screen = s < 1 ? Math.max(0.8, s) : 1
    scale = screen / s
    root.style.height = `${Math.round(STAGE_H * s)}px`
    css(stage, 'transform', `translateX(${r2((width - STAGE_W * s) / 2)}px) scale(${r2(s)})`)
  }

  return { render, layout }
}
