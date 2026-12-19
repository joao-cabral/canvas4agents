// The "App" file: Orbit's product screens on desktop and on a phone.

import { sparkline } from '../charts.js'
import {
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
  funnelCard,
  input,
  pager,
  sidebar,
  statCard,
  tabbar,
  table,
  tabs,
  toast,
} from '../components.js'
import {
  CHANNELS,
  COHORTS,
  CUSTOMERS,
  FUNNEL,
  kilo,
  money,
  PERIOD,
  REVENUE,
  REVENUE_PEAK,
  REVENUE_PREVIOUS,
  SOURCES,
  STATS,
  weekdayLabel,
  X_LABELS,
} from '../data.js'
import { icon } from '../icons.js'
import { orbitPage } from '../orbit.js'
import { arrow, loopAround, sketchSvg } from '../sketch.js'

export const APP_CSS = `
body.app { display: flex; align-items: stretch; position: relative; min-height: 100vh; }
.app > .sidebar { flex: none; }
.main { flex: 1; min-width: 0; padding: 24px 32px 40px; display: flex; flex-direction: column; gap: 20px; }
.page-head { display: flex; align-items: center; gap: 12px; }
.page-head h1 { font-size: 28px; line-height: 1.15; letter-spacing: -.025em; }
.page-head .crumbs { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--muted); margin-bottom: 4px; }
.page-head .crumbs svg { width: 12px; height: 12px; }
.page-head .spacer, .toolbar .spacer { flex: 1; }
.toolbar { display: flex; align-items: center; gap: 10px; }
.toolbar .compare { font-size: 13px; color: var(--muted); display: inline-flex; align-items: center; gap: 8px; margin-left: 6px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.grid-main { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 16px; }
.grid-2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; }
.health { display: flex; align-items: center; gap: 10px; }
.score { width: 56px; height: 4px; border-radius: 4px; background: var(--sunken); overflow: hidden; }
.score i { display: block; height: 100%; border-radius: 4px; }
.row-actions { color: var(--muted); display: grid; place-items: center; }
.dock { position: absolute; right: 32px; bottom: 28px; }
.main.with-dock { padding-bottom: 104px; }
`

const PHONE_CSS = `
body.phone { width: 390px; min-height: 844px; display: flex; flex-direction: column; position: relative; }
.statusbar { height: 50px; padding: 0 28px 0 34px; display: flex; align-items: center; justify-content: space-between; font: 600 16px var(--font); letter-spacing: -.01em; }
.statusbar .sb { display: flex; gap: 6px; align-items: center; }
.screen { flex: 1; padding: 8px 20px 28px; display: flex; flex-direction: column; gap: 16px; }
.phone .tabs { width: 100%; }
.phone .tabs .tab { flex: 1; justify-content: center; }
.phone .tabs.tabs-line { gap: 22px; }
.phone .tabs.tabs-line .tab { flex: none; }
.phone .tabbar { margin-top: auto; }
.screen.with-dock { padding-bottom: 96px; }
.phone .stat-value { font-size: 26px; }
.phone .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.phone .grid-2 .stat { padding: 16px; }
.phone .grid-2 .stat-value { font-size: 22px; }
.phone .grid-2 .stat-foot span:last-child { display: none; }
.hello { display: flex; align-items: center; gap: 12px; padding-top: 4px; }
.hello h1 { font-size: 20px; letter-spacing: -.02em; line-height: 1.2; }
.hello p { font-size: 13px; color: var(--muted); }
.hello .spacer { flex: 1; }
.section-label { font: 500 11px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--muted); margin-top: 4px; }
.title-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; }
.title-row h1 { font-size: 30px; letter-spacing: -.03em; line-height: 1.1; }
.inbox { display: flex; flex-direction: column; gap: 10px; }
.inbox .alert { font-size: 13.5px; }
.float-dock { position: absolute; left: 20px; right: 20px; bottom: 100px; display: flex; justify-content: center; }
.float-dock .toast { width: 100%; }
.appbar { display: flex; align-items: center; justify-content: space-between; padding: 2px 0; }
.appbar span { font-size: 15px; font-weight: 600; }
.report-meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 13px; color: var(--muted); }
.highlights { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 4px 18px; }
.highlights div { display: flex; gap: 12px; align-items: flex-start; padding: 14px 0; border-bottom: 1px solid var(--line); font-size: 14px; color: var(--ink-2); }
.highlights div:last-child { border-bottom: 0; }
.highlights b { color: var(--ink); font-weight: 600; }
.highlights .badge { margin-top: 1px; }
.actions-col { display: flex; flex-direction: column; gap: 10px; }
.actions-col .btn { width: 100%; height: 46px; }
`

const STATUS_ICONS = `<span class="sb"><svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor" aria-hidden="true"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg><svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M1.5 4.2a9.5 9.5 0 0 1 13 0M4 7a6 6 0 0 1 8 0"/><circle cx="8" cy="10" r="1" fill="currentColor" stroke="none"/></svg><svg width="27" height="13" viewBox="0 0 27 13" fill="none" aria-hidden="true"><rect x=".5" y=".5" width="23" height="12" rx="3.5" stroke="currentColor" opacity=".4"/><rect x="2" y="2" width="17" height="9" rx="2" fill="currentColor"/><path d="M25 4.5v4a2 2 0 0 0 0-4z" fill="currentColor" opacity=".45"/></svg></span>`
const STATUS_BAR = `<div class="statusbar"><span>9:41</span>${STATUS_ICONS}</div>`

const phonePage = (title: string, body: string) =>
  orbitPage({ title, bodyClass: 'phone', css: PHONE_CSS, body: `${STATUS_BAR}${body}` })

// ——— Dashboard pieces, shared with the landing page's product shot ———

export const statCards = () =>
  STATS.map((stat) =>
    statCard({
      label: stat.label,
      value: stat.value,
      delta: stat.delta,
      up: stat.up,
      note: stat.note,
      iconName: stat.icon,
      color: stat.color,
      spark: stat.spark,
    }),
  ).join('')

export function revenueCard(width = 706, height = 280): string {
  const peak = REVENUE[REVENUE_PEAK] ?? 0
  const before = REVENUE_PREVIOUS[REVENUE_PEAK] ?? 0
  return areaChartCard({
    title: 'Revenue',
    subtitle: 'Daily, this period vs. the previous 30 days',
    value: '$482,190',
    delta: '12.4%',
    legend: [
      { label: 'This period', color: 'var(--signal)' },
      { label: 'Previous period', color: 'var(--indigo)', dashed: true },
    ],
    chart: {
      width,
      height,
      max: 40_000,
      format: kilo,
      xLabels: X_LABELS,
      series: [
        { values: REVENUE, color: '#ff5a1f', fill: true },
        { values: REVENUE_PREVIOUS, color: '#4c5bd4', dashed: true },
      ],
      highlight: {
        index: REVENUE_PEAK,
        title: `${weekdayLabel(REVENUE_PEAK)} · Black Friday`,
        rows: [
          { color: '#ff5a1f', label: 'This period', value: money(peak) },
          { color: '#4c5bd4', label: 'Previous', value: money(before) },
        ],
      },
    },
  })
}

export const channelsCard = (stacked = true, total = { full: '$482,190', short: '$482k' }) =>
  donutCard({
    title: 'Revenue by channel',
    subtitle: `Share of ${total.full}`,
    segments: CHANNELS,
    value: total.short,
    caption: 'total revenue',
    size: 168,
  }).replace('class="donut-row"', `class="donut-row${stacked ? ' is-stacked' : ''}"`)

function sourceRow(source: (typeof SOURCES)[number]): string {
  const color =
    source.status.tone === 'Danger'
      ? 'var(--red)'
      : source.status.tone === 'Success'
        ? 'var(--teal)'
        : source.status.tone === 'Info'
          ? 'var(--indigo)'
          : '#8b8f99'
  return `<tr><td><div class="cell"><span class="src">${icon(source.icon)}</span><span class="strong" style="color:var(--ink);font-weight:500">${source.name}<small>${source.detail}</small></span></div></td><td class="num">${source.sessions}</td><td class="num">${source.signups}</td><td class="num">${source.conversion}</td><td class="num strong">${source.revenue}</td><td>${sparkline(source.trend, { color, width: 96, height: 28, fill: false })}</td><td>${badge(source.status.label, source.status.tone)}</td></tr>`
}

export const sourcesTable = (count = SOURCES.length) =>
  table({
    title: 'Top sources',
    toolbar: `${tabs(['Revenue', 'Sessions', 'Conversion'], 0)}${button('View all', { variant: 'Small', iconRight: 'arrowRight' })}`,
    head: [
      { label: 'Source' },
      { label: 'Sessions', num: true },
      { label: 'Orders', num: true },
      { label: 'Conv. rate', num: true },
      { label: 'Revenue', num: true },
      { label: 'Last 14 days', num: true, width: 140 },
      { label: 'Status', width: 120 },
    ],
    rows: SOURCES.slice(0, count).map(sourceRow),
  })

// ——— Desktop ———

/** Where the revenue chart lands on the Dashboard (page px), for the sketch around it. */
const REVENUE_BOX = { x: 272, y: 373, width: 747, height: 426 }

export function dashboard(): string {
  const loop = loopAround(REVENUE_BOX, { margin: 9, seed: 4 })
  // From the empty part of the sidebar up to the left edge of the loop.
  const pointer = arrow({ x: 112, y: 820 }, { x: 246, y: 660 }, -0.3, 7)
  const body = `${sidebar({ active: 'Overview' })}
<main class="main">
  <div class="page-head">
    <div><div class="crumbs">Lumen Supply Co.${icon('chevronRight')}Dashboards</div><h1>Overview</h1></div>
    <span class="spacer"></span>
    ${input({ state: 'Search', placeholder: 'Search reports, customers, events…', iconLeft: 'search', kbd: '⌘K', width: 300 })}
    ${button('', { variant: 'Icon', iconLeft: 'bell', title: 'Notifications' })}
  </div>
  <div class="toolbar">
    ${tabs(['Today', '7 days', '30 days', '90 days', '12 months'], 2)}
    ${button(PERIOD, { variant: 'Small', iconLeft: 'calendar' })}
    <span class="compare">Compared to the previous period</span>
    <span class="spacer"></span>
    ${button('Export', { variant: 'Secondary', iconLeft: 'download' })}
    ${button('Share report', { variant: 'Primary', iconLeft: 'share' })}
  </div>
  <div class="grid-4">${statCards()}</div>
  <div class="grid-main">${revenueCard()}${channelsCard()}</div>
  <div class="grid-2">${funnelCard({ title: 'Checkout funnel', subtitle: 'Sessions that reached each step', steps: FUNNEL, width: 520, height: 176, right: badge('3.42% overall', 'Signal') })}${cohortCard({ title: 'Retention by cohort', subtitle: 'Customers who came back, by week of first order', cohorts: COHORTS, right: button('Weekly', { variant: 'Small', iconRight: 'chevronDown' }) })}</div>
  ${sourcesTable()}
</main>
${sketchSvg([loop, ...pointer])}`
  return orbitPage({ title: 'Orbit · Overview', bodyClass: 'app', css: APP_CSS, body })
}

function customerRow(customer: (typeof CUSTOMERS)[number], index: number): string {
  const selected = index === 2 || index === 8
  const scoreColor =
    customer.score >= 70 ? 'var(--teal)' : customer.score >= 50 ? 'var(--amber)' : 'var(--red)'
  const planTone =
    customer.plan === 'Scale' ? 'Signal' : customer.plan === 'Growth' ? 'Info' : 'Neutral'
  return `<tr${selected ? ' class="is-selected"' : ''}><td style="width:44px">${checkbox(selected)}</td><td><div class="cell">${avatar(customer.name, customer.photo ? { photo: customer.photo } : {})}<span style="color:var(--ink);font-weight:500">${customer.name}<small>${customer.email}</small></span></div></td><td>${customer.company}</td><td>${badge(customer.plan, planTone)}</td><td class="num strong">${customer.mrr}</td><td class="num">${customer.seats}</td><td><div class="health">${badge(customer.health.label, customer.health.tone)}</div></td><td><div class="health"><span class="score"><i style="width:${customer.score}%;background:${scoreColor}"></i></span><span class="num" style="font-size:13px">${customer.score}</span></div></td><td>${customer.lastSeen}</td><td><span class="row-actions">${icon('more')}</span></td></tr>`
}

export function customers(): string {
  const body = `${sidebar({ active: 'Customers' })}
<main class="main with-dock">
  <div class="page-head">
    <div><div class="crumbs">Lumen Supply Co.${icon('chevronRight')}People</div><h1>Customers</h1></div>
    <span class="spacer"></span>
    ${button('Import', { variant: 'Secondary', iconLeft: 'download' })}
    ${button('Add customer', { variant: 'Primary', iconLeft: 'plus' })}
  </div>
  <div class="grid-4">
    ${statCard({ label: 'Monthly recurring revenue', value: '$1.24M', delta: '4.2%', up: true, note: 'vs. last month', iconName: 'chart', color: 'var(--teal)' })}
    ${statCard({ label: 'Net revenue retention', value: '112%', delta: '3 pt', up: true, note: 'trailing 12 months', iconName: 'refresh', color: 'var(--teal)' })}
    ${statCard({ label: 'Accounts at risk', value: '214', delta: '14', up: false, note: 'new this week', iconName: 'alert', color: 'var(--red)' })}
    ${statCard({ label: 'Avg. health score', value: '71', delta: '2', up: true, note: 'out of 100', iconName: 'shield', color: 'var(--teal)' })}
  </div>
  ${alert('Warning', '14 accounts moved to At risk this week.', ' Most of them stopped sending events after Dec 9; Copperleaf and Tidewater have renewals in January.', { action: 'Review accounts' })}
  ${tabs(
    [
      { label: 'All customers', count: '12,480' },
      { label: 'Active', count: '9,862' },
      { label: 'Trial', count: '1,140' },
      { label: 'At risk', count: '214' },
      { label: 'Churned', count: '1,264' },
    ],
    0,
    'Underline',
  )}
  ${table({
    toolbar: `${input({ state: 'Search', placeholder: 'Search by name, email or company', iconLeft: 'search', width: 320 })}${button('Plan: All', { variant: 'Small', iconRight: 'chevronDown' })}${button('Health', { variant: 'Small', iconRight: 'chevronDown' })}${button('Last seen: 30 days', { variant: 'Small', iconRight: 'chevronDown' })}<span class="spacer"></span><span class="muted" style="font-size:13px">2 selected</span>${button('Export', { variant: 'Small', iconLeft: 'download' })}${button('Columns', { variant: 'Small', iconLeft: 'filter' })}`,
    head: [
      { label: checkbox(false) },
      { label: 'Customer' },
      { label: 'Company' },
      { label: 'Plan' },
      { label: 'MRR', num: true },
      { label: 'Seats', num: true },
      { label: 'Health' },
      { label: 'Score' },
      { label: 'Last seen' },
      { label: '' },
    ],
    rows: CUSTOMERS.map(customerRow),
    foot: `Showing <b class="num" style="color:var(--ink);font-weight:500">1–12</b> of <b class="num" style="color:var(--ink);font-weight:500">12,480</b> customers${pager(1, 1040)}`,
  }).replace('<div class="table-top"><span class="spacer"></span>', '<div class="table-top">')}
</main>
<div class="dock">${toast('Exported 248 customers to CSV', { detail: 'customers-dec-18-2026.csv · 1.2 MB', action: 'Open' })}</div>`
  return orbitPage({ title: 'Orbit · Customers', bodyClass: 'app', css: APP_CSS, body })
}

// ——— Mobile ———

export function mobileOverview(): string {
  const [revenue, users, conversion] = STATS
  const top = SOURCES.slice(0, 4)
    .map(
      (source) =>
        `<tr><td><div class="cell"><span class="src">${icon(source.icon)}</span><span style="color:var(--ink);font-weight:500">${source.name}</span></div></td><td class="num strong">${source.revenue}</td></tr>`,
    )
    .join('')
  return phonePage(
    'Orbit · Mobile overview',
    `<div class="screen">
  <div class="hello">${avatar('Elena Marsh', { size: 'lg' })}<div><p>Good morning</p><h1>Elena Marsh</h1></div><span class="spacer"></span>${button('', { variant: 'Icon', iconLeft: 'bell', title: 'Alerts' })}</div>
  ${tabs(['Today', '7D', '30D', '12M'], 2)}
  ${revenue ? statCard({ label: revenue.label, value: revenue.value, delta: revenue.delta, up: revenue.up, note: revenue.note, iconName: revenue.icon, color: 'var(--signal)', spark: revenue.spark }) : ''}
  <div class="grid-2">
    ${users ? statCard({ label: users.label, value: users.value, delta: users.delta, up: users.up, note: users.note, iconName: users.icon, color: users.color }) : ''}
    ${conversion ? statCard({ label: 'Conversion', value: conversion.value, delta: conversion.delta, up: conversion.up, note: conversion.note, iconName: conversion.icon, color: conversion.color }) : ''}
  </div>
  ${areaChartCard({
    title: 'Revenue by day',
    subtitle: PERIOD,
    chart: {
      width: 310,
      height: 170,
      max: 40_000,
      ticks: 2,
      format: kilo,
      xLabels: [0, 14, 29].map(
        (index) => X_LABELS.find((label) => label.index === index) ?? { index, label: '' },
      ),
      series: [
        { values: REVENUE, color: '#ff5a1f', fill: true },
        { values: REVENUE_PREVIOUS, color: '#4c5bd4', dashed: true },
      ],
    },
  })}
  ${table({ title: 'Top sources', toolbar: button('All', { variant: 'Small' }), head: [{ label: 'Source' }, { label: 'Revenue', num: true }], rows: [top] })}
</div>
${tabbar('Overview')}`,
  )
}

export function mobileAlerts(): string {
  return phonePage(
    'Orbit · Mobile alerts',
    `<div class="screen with-dock">
  <div class="title-row"><h1>Alerts</h1>${button('Mark all read', { variant: 'Small', iconLeft: 'check' })}</div>
  ${tabs(
    [
      { label: 'All', count: '8' },
      { label: 'Unread', count: '3' },
      { label: 'Muted', count: '2' },
    ],
    0,
    'Underline',
  )}
  <div class="section-label">Today</div>
  <div class="inbox">
    ${alert('Danger', 'Checkout conversion −18% in Germany', 'Since 08:40 CET, 612 sessions hit a timeout on the payment step.', { time: '09:12' })}
    ${alert('Warning', 'Paid social cost per order up 24%', 'Instagram cost $31.20 per order yesterday, against $25.10 last week.', { time: '08:03' })}
    ${alert('Success', 'December revenue goal reached', 'The $280,000 target was hit on Dec 18, 13 days early.', { time: '07:30' })}
  </div>
  <div class="section-label">Yesterday</div>
  <div class="inbox">
    ${alert('Info', 'Weekly report is ready', 'Dec 7 – 13: revenue $118,240, up 8.9% on the week before.', { time: 'Thu' })}
    ${alert('Warning', 'Event volume at 82% of your plan', '8.2M of 10M events used; the count resets on Jan 1.', { time: 'Thu' })}
  </div>
</div>
<div class="float-dock">${toast('Alert muted for 24 hours', { action: 'Undo' })}</div>
${tabbar('Alerts')}`,
  )
}

export function mobileReport(): string {
  return phonePage(
    'Orbit · Mobile report',
    `<div class="screen">
  <div class="appbar">${button('', { variant: 'Icon', iconLeft: 'chevronLeft', title: 'Back' })}<span>Weekly report</span>${button('', { variant: 'Icon', iconLeft: 'share', title: 'Share' })}</div>
  <div><div class="section-label">Lumen Supply Co.</div><h1 style="font-size:30px;letter-spacing:-.03em;line-height:1.15;margin-top:6px">Dec 7 – 13, 2026</h1></div>
  <div class="report-meta"><span>Sent Mon, Dec 14 · 08:00</span>${avatarGroup(['Elena Marsh', 'Jonas Weber', 'Priya Raman'], 3)}</div>
  ${barChartCard({
    title: 'Orders per day',
    value: '1,046',
    delta: '8.9%',
    chart: {
      values: [128, 141, 139, 152, 187, 166, 133],
      labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      width: 310,
      height: 160,
      color: 'var(--signal)',
      muted: '#f6d9cc',
      highlight: 4,
      valueLabels: true,
    },
  })}
  ${channelsCard(true, { full: '$118,240', short: '$118k' })}
  <div class="highlights">
    <div>${badge('Up', 'Success')}<span><b>Newsletter</b> drove $19,840, its best week since launch.</span></div>
    <div>${badge('Down', 'Danger')}<span><b>Paid social</b> conversion fell to 1.8% after the Dec 9 creative change.</span></div>
    <div>${badge('New', 'Info')}<span><b>Product Hunt</b> still converts at 4.4%, a week after the Dec 2 launch.</span></div>
  </div>
  <div class="actions-col">${button('Share with the team', { variant: 'Primary', iconLeft: 'share' })}${button('Download PDF', { variant: 'Secondary', iconLeft: 'download' })}</div>
</div>
${tabbar('Reports')}`,
  )
}

export const APP_ARTBOARDS = [
  { id: 'dashboard', name: 'Dashboard', width: 1440, html: dashboard() },
  { id: 'customers', name: 'Customers', width: 1440, html: customers() },
  { id: 'mobile-overview', name: 'Mobile · Overview', width: 390, html: mobileOverview() },
  { id: 'mobile-alerts', name: 'Mobile · Alerts', width: 390, html: mobileAlerts() },
  { id: 'mobile-report', name: 'Mobile · Report', width: 390, html: mobileReport() },
]
