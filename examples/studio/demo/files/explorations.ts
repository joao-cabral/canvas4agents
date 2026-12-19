// The "Explorations" file: two directions for the hero of orbit.so, as proposals for "Keep this".
import { CUSTOMER_LOGOS, orbitRings, wordmark } from '../art.js'
import { avatarGroup, badge, button, navbar, sidebar, statCard } from '../components.js'
import { STATS } from '../data.js'
import { icon } from '../icons.js'
import { orbitPage } from '../orbit.js'
import { APP_CSS, revenueCard } from './app.js'

// ——— A: light and editorial ———

const EDITORIAL_CSS = `
body { position: relative; overflow: hidden; }
.ed { padding: 40px 72px 0; }
.ed-meta { display: flex; align-items: center; gap: 16px; font: 400 12px var(--mono); letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
.ed-meta .rule { flex: 1; height: 1px; background: var(--line-strong); }
.ed-meta b { color: var(--signal-ink); font-weight: 500; }
.ed h1 { margin-top: 40px; font-size: 128px; line-height: .92; letter-spacing: -.055em; font-weight: 600; }
.ed h1 span { color: #b3afa4; }
.ed-row { display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 48px; margin-top: 48px; padding-top: 28px; border-top: 1px solid var(--ink); align-items: start; }
.ed-row .lead { font-size: 18px; max-width: 34ch; }
.ed-row .ctas { display: flex; gap: 10px; flex-wrap: wrap; }
.ed-row .proof { display: flex; flex-direction: column; gap: 10px; font-size: 14px; color: var(--muted); }
.ed-row .proof b { color: var(--ink); font-weight: 600; }
.ed-stage { position: relative; margin: 72px -72px 0 0; height: 480px; overflow: hidden; }
.ed-shot { position: absolute; left: 260px; right: -80px; top: 0; height: 640px; border-radius: 18px; overflow: hidden; background: var(--paper); border: 1px solid var(--line); box-shadow: 0 40px 100px -30px rgba(21,23,28,.35); display: flex; transform: perspective(2400px) rotateX(14deg) rotateZ(-2deg); transform-origin: 50% 0; }
.ed-shot .main { padding: 22px 26px; gap: 16px; }
.ed-note { position: absolute; display: flex; flex-direction: column; gap: 4px; width: 210px; font-size: 13px; color: var(--ink-2); }
.ed-note .n { font: 500 12px var(--mono); color: var(--signal-ink); }
.ed-note::before { content: ''; position: absolute; height: 1px; background: var(--ink); }
.ed-note.a { left: 0; top: 40px; }
.ed-note.a::before { left: 180px; top: 9px; width: 120px; }
.ed-note.b { left: 0; top: 230px; }
.ed-note.b::before { left: 180px; top: 9px; width: 160px; }
`

export function proposalA(): string {
  const [revenue, users] = STATS
  const body = `${navbar({ active: 'Product' })}
<section class="ed">
  <div class="ed-meta"><b>Orbit 3.0</b><span>December 2026</span><span class="rule"></span><span>Analytics for teams that ship every week</span></div>
  <h1>The numbers moved.<br><span>Orbit knows why.</span></h1>
  <div class="ed-row">
    <p class="lead">Live dashboards, funnels and alerts that name the release, the campaign or the country behind every change.</p>
    <div class="ctas">${button('Start free trial', { variant: 'Large', iconRight: 'arrowRight' })}${button('Book a demo', { variant: 'Secondary', size: 'lg' })}</div>
    <div class="proof">${avatarGroup(['Priya Raman', 'Tomás Ferreira', 'Hannah Weiss', 'Kenji Watanabe'])}<span><b>4,800+ teams</b> found the why last month, from Brightline to Halcyon Health.</span></div>
  </div>
  <div class="ed-stage">
    <div class="ed-note a"><span class="n">01 — Live</span>Black Friday at $30,063, flagged 4 minutes into the spike.</div>
    <div class="ed-note b"><span class="n">02 — Explained</span>Conversion down 0.31 pt: Instagram traffic, since the Dec 9 creative.</div>
    <div class="ed-shot">
      ${sidebar({ active: 'Overview' })}
      <div class="main">
        <div class="grid-4">${[revenue, users]
          .map((stat) =>
            stat
              ? statCard({
                  label: stat.label,
                  value: stat.value,
                  delta: stat.delta,
                  up: stat.up,
                  note: stat.note,
                  iconName: stat.icon,
                  color: stat.color,
                  spark: stat.spark,
                })
              : '',
          )
          .join(
            '',
          )}${statCard({ label: 'Conversion rate', value: '3.42%', delta: '0.31 pt', up: false, note: 'vs. 3.73%', iconName: 'target', color: 'var(--red)' })}${statCard({ label: 'Avg. order value', value: '$109.81', delta: '2.8%', up: true, note: 'vs. $106.82', iconName: 'layers', color: 'var(--amber)' })}</div>
        ${revenueCard(900, 250)}
      </div>
    </div>
  </div>
</section>`
  return orbitPage({ title: 'Orbit · Hero A', css: APP_CSS + EDITORIAL_CSS, body })
}

// ——— B: dark, a live number in orbit ———

const NIGHT_CSS = `
body { position: relative; overflow: hidden; background: radial-gradient(70% 60% at 75% 40%, rgba(255, 90, 31, .14), transparent 60%), radial-gradient(50% 50% at 10% 100%, rgba(76, 91, 212, .14), transparent 70%), var(--night); color: #e9eaee; }
.night { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; padding: 48px 72px 40px; align-items: center; }
.live { display: inline-flex; align-items: center; gap: 10px; height: 32px; padding: 0 14px; border-radius: 999px; border: 1px solid var(--night-line); background: rgba(255,255,255,.03); font: 400 12px var(--mono); letter-spacing: .04em; color: #b9bdc7; }
.live i { width: 8px; height: 8px; border-radius: 50%; background: #4fd1c5; box-shadow: 0 0 0 4px rgba(79, 209, 197, .18); }
.big { margin-top: 28px; font: 500 120px/1 var(--mono); letter-spacing: -.06em; color: #fff; }
.big small { display: block; margin-top: 14px; font: 400 15px var(--mono); letter-spacing: 0; color: #4fd1c5; }
.night h1 { margin-top: 36px; font-size: 56px; letter-spacing: -.04em; color: #fff; max-width: 17ch; }
.night .lead { margin-top: 18px; color: #9aa0ad; max-width: 32em; }
.night .ctas { display: flex; gap: 12px; margin-top: 32px; }
.night .btn-secondary { background: transparent; color: #fff; border-color: #343a48; }
.ticks { display: flex; gap: 36px; margin-top: 44px; padding-top: 24px; border-top: 1px solid var(--night-line); }
.ticks div { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: #7b8190; }
.ticks b { font: 500 22px var(--mono); color: #fff; letter-spacing: -.02em; }
.art { position: relative; height: 680px; display: grid; place-items: center; }
.chip { position: absolute; display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-radius: 12px; background: rgba(24, 28, 37, .86); border: 1px solid var(--night-line); box-shadow: 0 20px 40px -10px rgba(0,0,0,.5); font-size: 13px; color: #e9eaee; white-space: nowrap; }
.chip .mono { color: #fff; font-weight: 500; }
.chip svg { width: 16px; height: 16px; color: #9aa0ad; }
.chip.c1 { top: 110px; left: 10px; }
.chip.c2 { top: 500px; right: 0; }
.chip.c3 { bottom: 120px; left: 60px; }
.night-logos { display: flex; justify-content: space-between; align-items: center; padding: 28px 72px 48px; border-top: 1px solid var(--night-line); margin: 0 72px; padding-left: 0; padding-right: 0; }
.night-logos .wordmark { display: inline-flex; align-items: center; gap: 9px; font-size: 18px; color: #6f7686; }
`

export function proposalB(): string {
  const body = `${navbar({ dark: true, active: 'Product' })}
<section class="night">
  <div>
    <span class="live"><i></i>LIVE · EVENTS IN THE LAST HOUR</span>
    <div class="big">1,284,503<small>↑ 18,240 in the last minute</small></div>
    <h1>Every event in orbit. Every change explained.</h1>
    <p class="lead">Orbit watches your product, revenue and campaigns in real time, and tells you why a number moved before anyone has to ask.</p>
    <div class="ctas">${button('Start free trial', { variant: 'Large', iconRight: 'arrowRight' })}${button('Watch the 2-minute tour', { variant: 'Secondary', size: 'lg', iconLeft: 'play' })}</div>
    <div class="ticks"><div><b>$14,902</b>revenue today</div><div><b>2,318</b>people online</div><div><b>0</b>open alerts</div></div>
  </div>
  <div class="art">
    ${orbitRings({ size: 640, id: 'hero-b' })}
    <div class="chip c1">${icon('trendingUp')}Newsletter revenue <span class="mono">+42%</span>${badge('Growing', 'Success')}</div>
    <div class="chip c2">${icon('alert')}Checkout · Germany <span class="mono">−18%</span>${badge('Explained', 'Signal')}</div>
    <div class="chip c3">${icon('zap')}Black Friday peak <span class="mono">$30,063</span></div>
  </div>
</section>
<div class="night-logos">${CUSTOMER_LOGOS.map(wordmark).join('')}</div>`
  return orbitPage({ title: 'Orbit · Hero B', css: NIGHT_CSS, body })
}

export const EXPLORATION_ARTBOARDS = [
  { id: 'hero-a', name: 'Proposal A', group: 'Hero', width: 1440, html: proposalA() },
  { id: 'hero-b', name: 'Proposal B', group: 'Hero', width: 1440, html: proposalB() },
]
