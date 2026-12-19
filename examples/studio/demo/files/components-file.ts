// The "Components" file: Orbit's design system as a documentation site. The marked instances on
// these artboards are the project's component library: the Studio's Insert panel and the agent's
// `canvas_components` read them from here, and every screen reuses the same markup.

import { series, sparkline } from '../charts.js'
import {
  accordion,
  alert,
  areaChartCard,
  avatar,
  avatarGroup,
  badge,
  barChartCard,
  button,
  checkbox,
  cohortCard,
  donutCard,
  emptyState,
  featureCard,
  funnelCard,
  input,
  navbar,
  pricingCard,
  sidebar,
  statCard,
  tabbar,
  table,
  tabs,
  testimonial,
  toast,
  toggle,
} from '../components.js'
import {
  CHANNELS,
  COHORTS,
  FUNNEL,
  kilo,
  REVENUE,
  REVENUE_PREVIOUS,
  SOURCES,
  STATS,
  X_LABELS,
} from '../data.js'
import { ICON_NAMES, icon } from '../icons.js'
import { LOGO_SVG, orbitPage } from '../orbit.js'

const DOC_CSS = `
body { background: var(--paper); }
.doc-top { height: 60px; display: flex; align-items: center; gap: 12px; padding: 0 48px; border-bottom: 1px solid var(--line); font-size: 14px; color: var(--muted); background: rgba(255,255,255,.5); }
.doc-top .logo { color: var(--ink); font-size: 16px; }
.doc-top .logo svg { width: 22px; height: 22px; }
.doc-top .sep { color: var(--line-strong); }
.doc-top .here { color: var(--ink); font-weight: 500; }
.doc-top .spacer { flex: 1; }
.doc-top .ver { font: 400 12px var(--mono); }
.doc-hero { padding: 64px 48px 24px; display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: end; }
.doc-hero h1 { font-size: 56px; letter-spacing: -.04em; margin-top: 12px; }
.doc-hero .lead { font-size: 17px; }
.doc-section { padding: 48px 48px 8px; }
.doc-head { display: grid; grid-template-columns: 280px 1fr; gap: 48px; margin-bottom: 24px; align-items: baseline; }
.doc-head h2 { font-size: 26px; letter-spacing: -.025em; }
.doc-head p { font-size: 14px; color: var(--muted); max-width: 62ch; }
.doc-head code, .doc-note code { font: 500 12px var(--mono); color: var(--ink-2); background: var(--sunken); padding: 2px 6px; border-radius: 5px; }
.board { background: var(--surface); border: 1px solid var(--line); border-radius: 20px; padding: 32px; }
.board.sunken { background: #fbfaf7; }
.board.night { background: var(--night); border-color: var(--night); }
.specs { display: flex; flex-wrap: wrap; gap: 28px 32px; align-items: flex-end; }
.specs.top { align-items: flex-start; }
.spec { display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
.spec.grow { flex: 1; min-width: 0; align-self: stretch; align-items: stretch; }
.spec > code { font: 400 11px var(--mono); color: var(--muted); letter-spacing: .02em; }
.spec > code b { color: var(--ink); font-weight: 500; }
.board.night .spec > code { color: #7b8190; }
.board.night .spec > code b { color: #fff; }
.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; }
.grid-2 > .spec, .grid-3 > .spec { align-items: stretch; }
.divider { height: 1px; background: var(--line); margin: 28px 0; }
.doc-note { margin-top: 16px; font-size: 13px; color: var(--muted); display: flex; gap: 8px; align-items: center; }
.doc-note svg { width: 14px; height: 14px; color: var(--signal); }
.doc-foot { padding: 56px 48px 48px; font: 400 12px var(--mono); color: var(--muted); display: flex; justify-content: space-between; }

/* Foundations */
.swatches { display: grid; grid-template-columns: repeat(5, 1fr); gap: 16px; }
.swatch { border: 1px solid var(--line); border-radius: 14px; overflow: hidden; background: var(--surface); }
.swatch .chip { height: 84px; border-bottom: 1px solid rgba(0,0,0,.05); }
.swatch .meta { padding: 12px 14px; display: flex; flex-direction: column; gap: 2px; }
.swatch .meta b { font-size: 13px; font-weight: 600; }
.swatch .meta span { font: 400 11px var(--mono); color: var(--muted); }
.swatch-group { margin-bottom: 28px; }
.swatch-group:last-child { margin-bottom: 0; }
.swatch-group h4 { font: 500 11px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin-bottom: 12px; }
.type-row { display: grid; grid-template-columns: 220px 1fr; gap: 32px; align-items: baseline; padding: 20px 0; border-bottom: 1px solid var(--line); }
.type-row:first-child { padding-top: 0; }
.type-row:last-child { border-bottom: 0; padding-bottom: 0; }
.type-row code { font: 400 11px/1.7 var(--mono); color: var(--muted); }
.type-row code b { display: block; color: var(--ink); font-weight: 500; font-size: 12px; }
.radii { display: flex; gap: 24px; }
.radius-box { width: 120px; height: 96px; background: var(--signal-soft); border: 1.5px solid var(--signal); }
.shadows { display: flex; gap: 32px; }
.shadow-box { width: 200px; height: 120px; background: var(--surface); border-radius: 16px; display: grid; place-items: center; font: 400 11px var(--mono); color: var(--muted); }
.space-row { display: grid; grid-template-columns: 64px 1fr; align-items: center; gap: 16px; font: 400 11px var(--mono); color: var(--muted); padding: 5px 0; }
.space-row i { display: block; height: 12px; background: var(--indigo); border-radius: 3px; opacity: .85; }
.icons { display: grid; grid-template-columns: repeat(10, 1fr); gap: 8px; }
.icons div { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 16px 4px 12px; border-radius: 10px; background: #fbfaf7; border: 1px solid var(--line); color: var(--ink); }
.icons div svg { width: 22px; height: 22px; }
.icons span { font: 400 10px var(--mono); color: var(--muted); }
.principles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.principles div { border-top: 2px solid var(--ink); padding-top: 14px; display: flex; flex-direction: column; gap: 6px; }
.principles b { font-size: 15px; }
.principles p { font-size: 14px; color: var(--muted); }

/* Showing app pieces at their real size */
.stage-app { display: flex; gap: 24px; align-items: flex-start; }
.stage-app .sidebar { height: 820px; border-radius: 16px; }
.spark-panel { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 8px 20px; display: flex; flex-direction: column; }
.spark-panel > div { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 0; border-bottom: 1px solid var(--line); font-size: 14px; font-weight: 500; }
.spark-panel > div:last-child { border-bottom: 0; }
.spark-panel small { display: block; font: 400 11px var(--mono); color: var(--muted); }
.spark-panel svg.spark { width: 160px; height: 40px; }
.anatomy { display: flex; flex-direction: column; gap: 14px; font-size: 13px; color: var(--ink-2); max-width: 280px; padding-top: 8px; }
.anatomy div { display: grid; grid-template-columns: 28px 1fr; gap: 8px; }
.anatomy b { font: 500 11px var(--mono); color: var(--signal-ink); }
.anatomy span small { display: block; color: var(--muted); font-size: 12px; margin-top: 2px; }
.phone-frame { width: 390px; border-radius: 28px; border: 1px solid var(--line); overflow: hidden; background: var(--paper); }
.phone-frame .screen-mock { height: 520px; padding: 20px; display: flex; flex-direction: column; gap: 10px; }
.phone-frame .screen-mock i { display: block; height: 12px; border-radius: 6px; background: var(--sunken); }
`

const spec = (instance: string, label: string, extra = '') =>
  `<div class="spec${extra ? ` ${extra}` : ''}">${instance}<code>${label}</code></div>`

function docPage({
  number,
  title,
  lead,
  body,
}: {
  number: string
  title: string
  lead: string
  body: string
}): string {
  return orbitPage({
    title: `Orbit Design System · ${title}`,
    css: DOC_CSS,
    body: `<header class="doc-top"><a class="logo" href="#">${LOGO_SVG}Orbit</a><span class="sep">/</span><span>Design system</span><span class="sep">/</span><span class="here">${title}</span><span class="spacer"></span><span class="ver">v3.0 · updated Dec 16, 2026</span></header>
<div class="doc-hero"><div><span class="eyebrow">${number}</span><h1>${title}</h1></div><p class="lead">${lead}</p></div>
${body}
<footer class="doc-foot"><span>Orbit Design System · ${number}</span><span>Geist &amp; Geist Mono · 4 px grid</span></footer>`,
  })
}

const section = (title: string, description: string, content: string) =>
  `<section class="doc-section"><div class="doc-head"><h2>${title}</h2><p>${description}</p></div>${content}</section>`

// ——— Foundations ———

const COLORS: readonly { group: string; items: readonly [string, string, string][] }[] = [
  {
    group: 'Neutrals',
    items: [
      ['Paper', '--paper', '#f6f5f1'],
      ['Surface', '--surface', '#ffffff'],
      ['Sunken', '--sunken', '#efede7'],
      ['Line', '--line', '#e3e1da'],
      ['Line strong', '--line-strong', '#cfccc3'],
      ['Muted', '--muted', '#6b6f7a'],
      ['Ink 2', '--ink-2', '#3d414b'],
      ['Ink', '--ink', '#15171c'],
      ['Night', '--night', '#0f1218'],
      ['Night 2', '--night-2', '#181c25'],
    ],
  },
  {
    group: 'Signal',
    items: [
      ['Signal', '--signal', '#ff5a1f'],
      ['Signal ink', '--signal-ink', '#c2410c'],
      ['Signal soft', '--signal-soft', '#ffe8dd'],
    ],
  },
  {
    group: 'Data and status',
    items: [
      ['Teal', '--teal', '#0f9d94'],
      ['Indigo', '--indigo', '#4c5bd4'],
      ['Amber', '--amber', '#e0a21b'],
      ['Red', '--red', '#d63c3c'],
      ['Green', '--green', '#1f9d55'],
      ['Teal soft', '--teal-soft', '#d8f3ef'],
      ['Indigo soft', '--indigo-soft', '#e3e6fb'],
      ['Amber soft', '--amber-soft', '#fbefcf'],
      ['Red soft', '--red-soft', '#fbe1e1'],
      ['Green soft', '--green-soft', '#dcf3e5'],
    ],
  },
]

const TYPE: readonly { name: string; spec: string; sample: string; style: string }[] = [
  {
    name: 'Display',
    spec: '72 / 1.0 · 600 · −4.5%',
    sample: 'Every number, explained.',
    style: 'font-size:72px;line-height:1;letter-spacing:-.045em;font-weight:600',
  },
  {
    name: 'Heading 1',
    spec: '64 / 1.02 · 600 · −3.5%',
    sample: 'Revenue up 12.4%',
    style: 'font-size:64px;line-height:1.02;letter-spacing:-.035em;font-weight:600',
  },
  {
    name: 'Heading 2',
    spec: '40 / 1.08 · 600 · −3%',
    sample: 'Teams that stopped guessing.',
    style: 'font-size:40px;line-height:1.08;letter-spacing:-.03em;font-weight:600',
  },
  {
    name: 'Heading 3',
    spec: '20 / 1.25 · 600 · −1.5%',
    sample: 'Checkout funnel',
    style: 'font-size:20px;line-height:1.25;letter-spacing:-.015em;font-weight:600',
  },
  {
    name: 'Lead',
    spec: '19 / 1.55 · 400',
    sample: 'Orbit turns events into dashboards that tell you why a number changed.',
    style: 'font-size:19px;line-height:1.55;color:var(--ink-2)',
  },
  {
    name: 'Body',
    spec: '15 / 1.5 · 400',
    sample: 'Most teams send their first events in under 10 minutes.',
    style: 'font-size:15px',
  },
  {
    name: 'Small',
    spec: '13 / 1.45 · 400',
    sample: 'Compared to the previous 30 days',
    style: 'font-size:13px;color:var(--muted)',
  },
  {
    name: 'Figure',
    spec: 'Geist Mono 30 · 500 · tnum',
    sample: '$482,190 · 3.42%',
    style: 'font:500 30px/1.1 var(--mono);letter-spacing:-.02em',
  },
  {
    name: 'Eyebrow',
    spec: 'Geist Mono 12 · +8% · caps',
    sample: 'How it works',
    style:
      'font:400 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--signal-ink)',
  },
]

export function foundations(): string {
  const colors = COLORS.map(
    (group) =>
      `<div class="swatch-group"><h4>${group.group}</h4><div class="swatches">${group.items
        .map(
          ([name, token, hex]) =>
            `<div class="swatch"><div class="chip" style="background:${hex}"></div><div class="meta"><b>${name}</b><span>var(${token})</span><span>${hex}</span></div></div>`,
        )
        .join('')}</div></div>`,
  ).join('')
  const type = TYPE.map(
    (row) =>
      `<div class="type-row"><code><b>${row.name}</b>${row.spec}</code><div style="${row.style}">${row.sample}</div></div>`,
  ).join('')
  const radii = [
    ['radius-sm', 6, 'Buttons, fields'],
    ['radius', 10, 'Alerts, tabs'],
    ['radius-lg', 16, 'Cards, tables'],
    ['—', 32, 'Marketing panels'],
    ['pill', 999, 'Badges, toggles'],
  ]
    .map(([token, value, use]) =>
      spec(
        `<div class="radius-box" style="border-radius:${Math.min(Number(value), 48)}px"></div>`,
        `<b>${value === 999 ? '999' : value} px</b> · ${token}<br>${use}`,
      ),
    )
    .join('')
  const shadows = [
    ['--shadow', 'var(--shadow)', 'Raised: menus, popovers'],
    ['--shadow-lg', 'var(--shadow-lg)', 'Floating: toasts, dialogs'],
    ['focus', '0 0 0 3px rgba(21,23,28,.1), 0 0 0 1px var(--ink)', 'Focus ring'],
  ]
    .map(([token, value, use]) =>
      spec(
        `<div class="shadow-box" style="box-shadow:${value}">${token}</div>`,
        `<b>${token}</b> · ${use}`,
      ),
    )
    .join('')
  const spacing = [4, 8, 12, 16, 20, 24, 32, 40, 56, 80, 120]
    .map(
      (value) =>
        `<div class="space-row"><span>${value} px</span><i style="width:${value * 6}px"></i></div>`,
    )
    .join('')
  const icons = ICON_NAMES.map((name) => `<div>${icon(name, 22)}<span>${name}</span></div>`).join(
    '',
  )
  const body = [
    section(
      'Principles',
      'Orbit is read on a second monitor all day long. It should feel calm, exact and warm: paper, ink and one signal color for what needs attention now.',
      `<div class="principles"><div><b>Numbers first</b><p>Every figure is set in Geist Mono with tabular digits, so columns line up and changes are easy to spot.</p></div><div><b>One loud color</b><p>Signal orange marks what moved or needs action. Data uses teal, indigo and amber, never signal.</p></div><div><b>Quiet surfaces</b><p>Warm paper, white cards, hairline borders. Shadows only for things that float.</p></div></div>`,
    ),
    section(
      'Color',
      'Tokens are CSS variables on <code>:root</code>. Use the soft tints as backgrounds of badges and alerts, with the full color for text and icons.',
      `<div class="board">${colors}</div>`,
    ),
    section(
      'Typography',
      'Geist for words, Geist Mono for numbers. Headings are tight (negative tracking); body text stays at 1.5 line height.',
      `<div class="board">${type}</div>`,
    ),
    section(
      'Radius and elevation',
      'Corners grow with the size of the surface. Elevation is reserved for what sits above the page.',
      `<div class="board"><div class="specs">${radii}</div><div class="divider"></div><div class="specs">${shadows}</div></div>`,
    ),
    section(
      'Spacing',
      'A 4 px grid. Cards use 20–28 px of padding; sections of the marketing site 120 px.',
      `<div class="board">${spacing}</div>`,
    ),
    section(
      'Icons',
      `${ICON_NAMES.length} icons on a 24 px grid, 1.5 px round strokes in <code>currentColor</code>. Shown at 16 px in buttons and 17 px in navigation.`,
      `<div class="board"><div class="icons">${icons}</div></div>`,
    ),
  ].join('')
  return docPage({
    number: '01 — Foundations',
    title: 'Foundations',
    lead: 'The tokens every Orbit screen is built from: color, type, radius, elevation, spacing and icons.',
    body,
  })
}

// ——— Controls ———

export function controls(): string {
  const buttons = (
    [
      ['Primary', 'Start free'],
      ['Signal', 'Start free trial'],
      ['Secondary', 'Export'],
      ['Ghost', 'Sign in'],
      ['Danger', 'Delete report'],
      ['Small', 'Plan: All'],
      ['Large', 'Start free trial'],
      ['Disabled', 'Saving…'],
    ] as const
  )
    .map(([variant, label]) => spec(button(label, { variant }), `<b>Button</b> · ${variant}`))
    .join('')
  const withIcons = [
    spec(button('Share report', { variant: 'Primary', iconLeft: 'share' }), 'Primary · icon left'),
    spec(button('Export', { variant: 'Secondary', iconLeft: 'download' }), 'Secondary · icon left'),
    spec(button('View all', { variant: 'Small', iconRight: 'arrowRight' }), 'Small · icon right'),
    spec(
      button('', { variant: 'Icon', iconLeft: 'bell', title: 'Notifications' }),
      '<b>Button</b> · Icon',
    ),
  ].join('')
  const inputs = [
    spec(
      input({
        label: 'Work email',
        placeholder: 'you@company.com',
        hint: 'We send a sign-in link, no password.',
      }),
      '<b>Input</b> · Default',
      'grow',
    ),
    spec(
      input({
        label: 'Workspace name',
        value: 'Lumen Supply Co.',
        state: 'Focus',
        hint: 'Shown in reports and emails.',
      }),
      '<b>Input</b> · Focus',
      'grow',
    ),
    spec(
      input({
        label: 'Alert threshold',
        value: '-180%',
        state: 'Error',
        error: 'Enter a change between −100% and +1,000%.',
      }),
      '<b>Input</b> · Error',
      'grow',
    ),
    spec(
      input({
        label: 'Workspace ID',
        value: 'ws_8f2k1c90',
        state: 'Disabled',
        hint: 'Set when the workspace was created.',
      }),
      '<b>Input</b> · Disabled',
      'grow',
    ),
  ].join('')
  const selection = [
    spec(
      `<span class="check-row">${toggle(true)}Email me a weekly report</span>`,
      '<b>Toggle</b> · On',
    ),
    spec(
      `<span class="check-row">${toggle(false)}Mute alerts on weekends</span>`,
      '<b>Toggle</b> · Off',
    ),
    spec(
      `<span class="check-row">${checkbox(true)}Include refunds</span>`,
      '<b>Checkbox</b> · Checked',
    ),
    spec(
      `<span class="check-row">${checkbox(false)}Exclude internal traffic</span>`,
      '<b>Checkbox</b> · Unchecked',
    ),
  ].join('')
  const badges = (
    [
      ['Neutral', 'Stable'],
      ['Success', 'Growing'],
      ['Warning', 'Needs attention'],
      ['Danger', 'Declining'],
      ['Signal', 'Most popular'],
      ['Info', 'New'],
    ] as const
  )
    .map(([tone, text]) => spec(badge(text, tone), `<b>Badge</b> · ${tone}`))
    .join('')
  const avatars = [
    spec(
      `<span class="row">${avatar('Elena Marsh')}${avatar('Jonas Weber')}${avatar('Ruth Abebe', { size: 'lg' })}</span>`,
      '<b>Avatar</b> · Initials · 32 / 44',
    ),
    spec(
      `<span class="row">${avatar('Amara Okafor', { photo: 47 })}${avatar('Mateo Rossi', { photo: 12, size: 'lg' })}</span>`,
      '<b>Avatar</b> · Photo',
    ),
    spec(
      avatarGroup(['Elena Marsh', 'Jonas Weber', 'Priya Raman', 'Kenji Watanabe'], 6),
      '<b>Avatar</b> · Group',
    ),
  ].join('')
  const tabSet = [
    spec(
      tabs(['Today', '7 days', '30 days', '90 days', '12 months'], 2),
      '<b>Tabs</b> · Segmented',
    ),
    spec(
      tabs(
        [
          { label: 'All customers', count: '12,480' },
          { label: 'Active', count: '9,862' },
          { label: 'At risk', count: '214' },
          { label: 'Churned', count: '1,264' },
        ],
        0,
        'Underline',
      ),
      '<b>Tabs</b> · Underline',
      'grow',
    ),
  ].join('')
  const body = [
    section(
      'Button',
      'One primary or signal action per view. Signal is for conversion (sign up, start a trial); Primary for the main action inside the product. Buttons are <code>&lt;a class="btn"&gt;</code> with a modifier.',
      `<div class="board"><div class="specs">${buttons}</div><div class="divider"></div><div class="specs">${withIcons}</div></div>`,
    ),
    section(
      'Input',
      'Label above, hint or error below. The focus ring is ink at 10%; errors swap the border and ring for red and replace the hint.',
      `<div class="board"><div class="specs top">${inputs}</div><div class="divider"></div><div class="specs">${spec(input({ state: 'Search', placeholder: 'Search reports, customers, events…', iconLeft: 'search', kbd: '⌘K', width: 340 }), '<b>Input</b> · Search')}</div></div>`,
    ),
    section(
      'Toggle and checkbox',
      'Toggles apply at once (settings); checkboxes are part of a choice that is saved or applied later (filters, bulk selection).',
      `<div class="board"><div class="specs">${selection}</div></div>`,
    ),
    section(
      'Badge',
      'Status at a glance, never an action. Keep the label to one or two words; the dot carries the color for readers who skim.',
      `<div class="board"><div class="specs">${badges}</div></div>`,
    ),
    section(
      'Avatar',
      'Initials on one of seven colors picked from the name, or a photo. Groups overlap by 8 px with a 2 px ring.',
      `<div class="board"><div class="specs">${avatars}</div></div>`,
    ),
    section(
      'Tabs',
      'Segmented tabs switch a view in place (a date range). Underlined tabs split a page into sections and can carry a count.',
      `<div class="board"><div class="specs">${tabSet}</div></div>`,
    ),
  ].join('')
  return docPage({
    number: '02 — Controls',
    title: 'Controls',
    lead: 'Buttons, fields and selection controls: the pieces people click, type into and switch.',
    body,
  })
}

// ——— Data display ———

const sparkPanel = () =>
  `<div class="spark-panel">${[
    { label: 'Rising', note: 'teal', values: REVENUE, color: 'var(--teal)' },
    {
      label: 'Falling',
      note: 'red',
      values: series(31, 30, { base: 100, trend: -0.35, wave: 0.04 }),
      color: 'var(--red)',
    },
    { label: 'Flat', note: 'muted', values: REVENUE_PREVIOUS, color: '#8b8f99' },
  ]
    .map(
      (row) =>
        `<div><span>${row.label}<small>${row.note}</small></span>${sparkline(row.values, { color: row.color, width: 160, height: 40, fill: row.note !== 'muted' })}</div>`,
    )
    .join('')}</div>`

export function dataDisplay(): string {
  const [revenue, users] = STATS
  const stats = [
    revenue
      ? spec(
          statCard({
            label: revenue.label,
            value: revenue.value,
            delta: revenue.delta,
            up: revenue.up,
            note: revenue.note,
            iconName: revenue.icon,
            color: revenue.color,
            spark: revenue.spark,
          }),
          '<b>StatCard</b> · Sparkline',
          'grow',
        )
      : '',
    users
      ? spec(
          statCard({
            label: users.label,
            value: users.value,
            delta: users.delta,
            up: users.up,
            note: users.note,
            iconName: users.icon,
            color: users.color,
          }),
          '<b>StatCard</b> · Plain',
          'grow',
        )
      : '',
    spec(
      statCard({
        label: 'Accounts at risk',
        value: '214',
        delta: '14',
        up: false,
        note: 'new this week',
        iconName: 'alert',
        color: 'var(--red)',
        spark: [20, 22, 21, 25, 24, 28, 31, 30, 34, 38, 37, 41],
      }),
      '<b>StatCard</b> · Sparkline · down',
      'grow',
    ),
  ].join('')
  const area = areaChartCard({
    title: 'Revenue',
    subtitle: 'Daily, Nov 19 – Dec 18, 2026',
    value: '$482,190',
    delta: '12.4%',
    legend: [
      { label: 'This period', color: 'var(--signal)' },
      { label: 'Previous period', color: 'var(--indigo)', dashed: true },
    ],
    chart: {
      width: 1076,
      height: 260,
      max: 40_000,
      format: kilo,
      xLabels: X_LABELS,
      series: [
        { values: REVENUE, color: '#ff5a1f', fill: true },
        { values: REVENUE_PREVIOUS, color: '#4c5bd4', dashed: true },
      ],
    },
  })
  const bars = barChartCard({
    title: 'Orders per day',
    subtitle: 'Dec 7 – 13, 2026',
    value: '1,046',
    delta: '8.9%',
    chart: {
      values: [128, 141, 139, 152, 187, 166, 133],
      labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      width: 300,
      height: 180,
      color: 'var(--signal)',
      muted: '#f6d9cc',
      highlight: 4,
      valueLabels: true,
    },
  })
  const donutHtml = donutCard({
    title: 'Revenue by channel',
    subtitle: 'Share of $482,190',
    segments: CHANNELS,
    value: '$482k',
    caption: 'total revenue',
    size: 150,
  }).replace('class="donut-row"', 'class="donut-row is-stacked"')
  const funnel = funnelCard({
    title: 'Checkout funnel',
    subtitle: 'Sessions that reached each step',
    steps: FUNNEL,
    width: 470,
    height: 160,
    right: badge('3.42% overall', 'Signal'),
  })
  const cohort = cohortCard({
    title: 'Retention by cohort',
    subtitle: 'By week of first order',
    cohorts: COHORTS,
  })
  const tableHtml = table({
    title: 'Top sources',
    toolbar: button('View all', { variant: 'Small', iconRight: 'arrowRight' }),
    head: [
      { label: 'Source' },
      { label: 'Sessions', num: true },
      { label: 'Conv. rate', num: true },
      { label: 'Revenue', num: true },
      { label: 'Last 14 days', num: true, width: 140 },
      { label: 'Status', width: 120 },
    ],
    rows: SOURCES.slice(0, 3).map(
      (source) =>
        `<tr><td><div class="cell"><span class="src">${icon(source.icon)}</span><span style="color:var(--ink);font-weight:500">${source.name}<small>${source.detail}</small></span></div></td><td class="num">${source.sessions}</td><td class="num">${source.conversion}</td><td class="num strong">${source.revenue}</td><td>${sparkline(source.trend, { color: source.status.tone === 'Success' ? 'var(--teal)' : '#8b8f99', width: 96, height: 28, fill: false })}</td><td>${badge(source.status.label, source.status.tone)}</td></tr>`,
    ),
  })
  const body = [
    section(
      'StatCard',
      'One metric, its change and where it is heading. The delta compares with the previous period of the same length; red means worse for the business, not lower.',
      `<div class="board sunken"><div class="specs top">${stats}</div></div>`,
    ),
    section(
      'Chart',
      'Charts are inline SVG drawn at the size they are shown, so labels stay crisp. Signal for the current period, dashed indigo for the comparison, teal–indigo–amber for categories.',
      `<div class="board sunken">${spec(area, '<b>Chart</b> · Area')}<div class="divider"></div><div class="grid-3">${spec(bars, '<b>Chart</b> · Bars')}${spec(donutHtml, '<b>Chart</b> · Donut')}${spec(sparkPanel(), 'Sparkline · inside StatCard and Table', 'grow')}</div><div class="divider"></div><div class="grid-2">${spec(funnel, '<b>Chart</b> · Funnel')}${spec(cohort, '<b>Chart</b> · Cohort')}</div></div>`,
    ),
    section(
      'Table',
      'Numbers right-aligned in Geist Mono, the first column carries an icon or an avatar, status is a badge. Rows are 56–64 px; no zebra stripes.',
      `<div class="board sunken">${spec(tableHtml, '<b>Table</b> · Default', 'grow')}</div>`,
    ),
  ].join('')
  return docPage({
    number: '03 — Data display',
    title: 'Data display',
    lead: 'How Orbit shows numbers: stat cards, charts and tables, with the same data colors everywhere.',
    body,
  })
}

// ——— Navigation and feedback ———

export function navigationFeedback(): string {
  const body = [
    section(
      'Navbar',
      'The marketing site header: logo, five links, sign in and one call to action. The dark variant sits on night sections and the final call to action.',
      `<div class="board" style="padding:0;overflow:hidden">${navbar({ active: 'Product' })}</div><div class="doc-note">${icon('info')}Light · on paper and white</div><div class="board night" style="padding:0;overflow:hidden;margin-top:20px">${navbar({ dark: true, active: 'Pricing' })}</div><div class="doc-note">${icon('info')}Dark · <code>data-variant="Dark"</code></div>`,
    ),
    section(
      'Sidebar and tab bar',
      'The app is navigated from a dark sidebar on desktop and a four-item tab bar on phones. Counts are mono; a signal count means unread.',
      `<div class="board sunken"><div class="stage-app">${spec(sidebar({ active: 'Overview' }), '<b>Sidebar</b> · 240 px')}<div class="spec"><div class="phone-frame"><div class="screen-mock"><i style="width:45%;height:20px"></i><i style="width:80%"></i><i style="height:150px;border-radius:16px;margin-top:10px"></i><i style="height:110px;border-radius:16px"></i><i style="height:110px;border-radius:16px"></i></div>${tabbar('Overview')}</div><code><b>TabBar</b> · 390 px</code></div><div class="anatomy">${[
        ['01', 'Workspace switcher', 'Name and plan; opens the list of workspaces.'],
        ['02', 'Nav item', 'Icon, label and an optional count. Active: night-2 fill, white text.'],
        ['03', 'Unread count', 'Signal pill. Other counts stay mono and muted.'],
        ['04', 'Usage meter', 'Events used this month; turns amber at 80%.'],
        ['05', 'Tab bar', 'Four destinations; a signal dot marks unread alerts.'],
      ]
        .map(
          ([n, title, text]) => `<div><b>${n}</b><span>${title}<small>${text}</small></span></div>`,
        )
        .join('')}</div></div></div>`,
    ),
    section(
      'Alert',
      'Inline messages about the page or the data. Title in bold, one sentence after it, and at most one action.',
      `<div class="board"><div style="display:flex;flex-direction:column;gap:16px">${[
        spec(
          alert(
            'Info',
            'Your weekly report is ready.',
            ' Dec 7 – 13: revenue $118,240, up 8.9% on the week before.',
            { action: 'Open report' },
          ),
          '<b>Alert</b> · Info',
          'grow',
        ),
        spec(
          alert(
            'Success',
            'Warehouse sync is back on.',
            ' 1.2M events from Dec 17 were replayed into Snowflake.',
          ),
          '<b>Alert</b> · Success',
          'grow',
        ),
        spec(
          alert(
            'Warning',
            '14 accounts moved to At risk this week.',
            ' Most of them stopped sending events after Dec 9.',
            { action: 'Review accounts' },
          ),
          '<b>Alert</b> · Warning',
          'grow',
        ),
        spec(
          alert(
            'Danger',
            'Checkout conversion −18% in Germany.',
            ' 612 sessions hit a timeout on the payment step since 08:40 CET.',
            { action: 'Investigate' },
          ),
          '<b>Alert</b> · Danger',
          'grow',
        ),
      ].join('')}</div></div>`,
    ),
    section(
      'Toast and empty state',
      'Toasts confirm what just happened and offer an undo; they leave after 6 seconds. Empty states say what will appear and how to get it.',
      `<div class="board sunken"><div class="grid-2">${spec(`<div style="display:flex;flex-direction:column;gap:12px">${toast('Exported 248 customers to CSV', { detail: 'customers-dec-18-2026.csv · 1.2 MB', action: 'Open' })}${toast('Alert muted for 24 hours', { action: 'Undo' })}${toast('Report shared with 6 people', { detail: 'Weekly report · Dec 7 – 13' })}</div>`, '<b>Toast</b> · with detail, with action')}${spec(emptyState({ iconName: 'funnel', title: 'No funnels yet', body: 'Pick two or more events, like a product view and a purchase, to see where people drop off.', action: button('Create a funnel', { variant: 'Primary', iconLeft: 'plus' }) }), '<b>EmptyState</b>', 'grow')}</div></div>`,
    ),
  ].join('')
  return docPage({
    number: '04 — Navigation & feedback',
    title: 'Navigation & feedback',
    lead: 'Where people are, where they can go, and what the product tells them back.',
    body,
  })
}

// ——— Marketing ———

export function marketing(): string {
  const body = [
    section(
      'PricingCard and FeatureCard',
      'Three plans side by side, the middle one featured on night with a signal call to action. Prices in Geist Mono; features as a checked list.',
      `<div class="board sunken"><div class="grid-3" style="align-items:start">${spec(
        pricingCard({
          name: 'Starter',
          price: '$0',
          period: 'free forever',
          description: 'For side projects and young teams finding their first metrics.',
          features: ['1M events a month', '3 dashboards', '30-day history'],
          cta: 'Start for free',
        }),
        '<b>PricingCard</b> · Default',
      )}${spec(
        pricingCard({
          featured: true,
          name: 'Growth',
          price: '$79',
          description: 'For teams that run on their numbers every day.',
          features: [
            '10M events a month',
            'Unlimited dashboards',
            'Alerts with root cause',
            '2-year history',
          ],
          cta: 'Start 14-day trial',
          note: 'Billed monthly. Cancel any time.',
        }),
        '<b>PricingCard</b> · Featured',
      )}${spec(
        featureCard({
          iconName: 'bell',
          tone: 'amber',
          title: 'Alerts that explain',
          body: 'Orbit spots the anomaly and names the segment behind it: the country, the campaign or the release.',
          more: 'Learn more',
        }),
        '<b>FeatureCard</b> · icon tone: signal, teal, indigo, amber',
      )}</div></div>`,
    ),
    section(
      'Testimonial',
      'A real quote, a name and a role. The large variant adds the results the customer measured.',
      `<div class="board sunken"><div class="grid-2" style="align-items:stretch">${spec(
        testimonial({
          quote:
            'We replaced three tools and a pile of SQL with Orbit. Product managers build their own funnels now.',
          name: 'Tomás Ferreira',
          role: 'CTO, Kestrel Labs',
          photo: 13,
        }),
        '<b>Testimonial</b> · Default',
      )}${spec(
        testimonial({
          quote: 'Now Orbit tells us within minutes, and which release caused it.',
          name: 'Priya Raman',
          role: 'VP Growth, Brightline Studio',
          photo: 32,
          large: true,
          metrics: [
            { value: '−38%', label: 'time to detect issues' },
            { value: '+21%', label: 'trial to paid' },
          ],
        }),
        '<b>Testimonial</b> · Large',
      )}</div></div>`,
    ),
    section(
      'Accordion',
      'Questions in medium weight, one answer open at a time; plus to open, cross to close.',
      `<div class="board">${spec(
        accordion([
          {
            q: 'Does Orbit use cookies?',
            a: 'No. Orbit counts visitors without cookies or fingerprinting by default, so most sites need no consent banner for it.',
          },
          { q: 'Can my data stay in the EU?', a: '' },
          { q: 'Can I cancel at any time?', a: '' },
        ]),
        '<b>Accordion</b>',
        'grow',
      )}</div>`,
    ),
  ].join('')
  return docPage({
    number: '05 — Marketing',
    title: 'Marketing',
    lead: 'The blocks of orbit.so: pricing, proof and answers. Built from the same tokens as the product.',
    body,
  })
}

export const COMPONENT_ARTBOARDS = [
  { id: 'foundations', name: 'Foundations', width: 1280, html: foundations() },
  { id: 'controls', name: 'Controls', width: 1280, html: controls() },
  { id: 'data-display', name: 'Data display', width: 1280, html: dataDisplay() },
  {
    id: 'navigation-feedback',
    name: 'Navigation & feedback',
    width: 1280,
    html: navigationFeedback(),
  },
  { id: 'marketing', name: 'Marketing', width: 1280, html: marketing() },
]
