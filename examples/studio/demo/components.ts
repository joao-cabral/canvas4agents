// Orbit's components as HTML: each one marked `data-component="<Name>"` (and `data-variant`), the
// same markup on the "Components" file (the library the agent and the Insert panel read) and on
// every screen that uses it.
import { areaChart, barChart, donut, funnelChart, sparkline } from './charts.js'
import { type IconName, icon } from './icons.js'
import { LOGO_SVG } from './orbit.js'

const mark = (name: string, variant?: string) =>
  `data-component="${name}"${variant ? ` data-variant="${variant}"` : ''}`

// ——— Controls ———

export type ButtonVariant =
  | 'Primary'
  | 'Signal'
  | 'Secondary'
  | 'Ghost'
  | 'Danger'
  | 'Small'
  | 'Large'
  | 'Disabled'
  | 'Icon'

const BUTTON_CLASSES: Record<ButtonVariant, string> = {
  Primary: 'btn btn-primary',
  Signal: 'btn btn-signal',
  Secondary: 'btn btn-secondary',
  Ghost: 'btn btn-ghost',
  Danger: 'btn btn-danger',
  Small: 'btn btn-secondary btn-sm',
  Large: 'btn btn-signal btn-lg',
  Disabled: 'btn btn-primary is-disabled',
  Icon: 'btn btn-secondary btn-icon',
}

export function button(
  label: string,
  {
    variant = 'Primary',
    size,
    iconLeft,
    iconRight,
    title,
  }: {
    variant?: ButtonVariant
    size?: 'sm' | 'lg'
    iconLeft?: IconName
    iconRight?: IconName
    title?: string
  } = {},
): string {
  const classes = `${BUTTON_CLASSES[variant]}${size ? ` btn-${size}` : ''}`
  const disabled = variant === 'Disabled' ? ' aria-disabled="true"' : ''
  const label2 = title ? ` aria-label="${title}"` : ''
  return `<a class="${classes}" href="#" ${mark('Button', variant)}${disabled}${label2}>${iconLeft ? icon(iconLeft) : ''}${label}${iconRight ? icon(iconRight) : ''}</a>`
}

export type InputState = 'Default' | 'Focus' | 'Error' | 'Disabled' | 'Search'

export function input({
  label,
  value,
  placeholder,
  hint,
  error,
  state = 'Default',
  iconLeft,
  kbd,
  width,
}: {
  label?: string
  value?: string
  placeholder?: string
  hint?: string
  error?: string
  state?: InputState
  iconLeft?: IconName
  kbd?: string
  width?: number
}): string {
  const modifier = {
    Default: '',
    Focus: ' is-focus',
    Error: ' is-error',
    Disabled: ' is-disabled',
    Search: ' is-search',
  }[state]
  const text = value
    ? `<span class="value">${value}</span>`
    : `<span class="placeholder">${placeholder ?? ''}</span>`
  const box = `<div class="input${modifier}">${iconLeft ? icon(iconLeft) : ''}${text}${kbd ? `<span class="kbd">${kbd}</span>` : ''}</div>`
  const style = width ? ` style="width:${width}px"` : ''
  if (state === 'Search') return `<div class="field" ${mark('Input', state)}${style}>${box}</div>`
  return `<div class="field" ${mark('Input', state)}${style}>${label ? `<span class="label">${label}</span>` : ''}${box}${error ? `<span class="error">${error}</span>` : hint ? `<span class="hint">${hint}</span>` : ''}</div>`
}

export const toggle = (on: boolean) =>
  `<span class="toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" ${mark('Toggle', on ? 'On' : 'Off')}></span>`

export const checkbox = (on: boolean) =>
  `<span class="checkbox${on ? ' is-on' : ''}" role="checkbox" aria-checked="${on}" ${mark('Checkbox', on ? 'Checked' : 'Unchecked')}></span>`

export type Tone = 'Neutral' | 'Success' | 'Warning' | 'Danger' | 'Signal' | 'Info'

export const badge = (text: string, tone: Tone = 'Neutral') =>
  `<span class="badge${tone === 'Neutral' ? '' : ` badge-${tone.toLowerCase()}`}" ${mark('Badge', tone)}>${text}</span>`

const AVATAR_COLORS = [
  'av-teal',
  'av-indigo',
  'av-amber',
  'av-signal',
  'av-ink',
  'av-green',
  'av-rose',
]
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
const colorOf = (name: string) =>
  AVATAR_COLORS[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % AVATAR_COLORS.length]

export function avatar(name: string, { photo, size }: { photo?: number; size?: 'sm' | 'lg' } = {}) {
  const sizeClass = size ? ` avatar-${size}` : ''
  if (photo) {
    return `<span class="avatar${sizeClass}" ${mark('Avatar', 'Photo')}><img src="https://i.pravatar.cc/96?img=${photo}" alt="${name}" width="44" height="44"></span>`
  }
  return `<span class="avatar ${colorOf(name)}${sizeClass}" ${mark('Avatar', 'Initials')} title="${name}">${initials(name)}</span>`
}

export function avatarGroup(names: readonly string[], more?: number) {
  const items = names
    .map(
      (name) =>
        `<span class="avatar avatar-sm ${colorOf(name)}" title="${name}">${initials(name)}</span>`,
    )
    .join('')
  return `<span class="avatar-group" ${mark('Avatar', 'Group')}>${items}${more ? `<span class="avatar avatar-sm more">+${more}</span>` : ''}</span>`
}

// ——— Data display ———

export function statCard({
  label,
  value,
  delta,
  up,
  note,
  iconName,
  color,
  spark,
}: {
  label: string
  value: string
  delta: string
  up: boolean
  note: string
  iconName: IconName
  color: string
  spark?: readonly number[]
}): string {
  return `<div class="stat" ${mark('StatCard', spark ? 'Sparkline' : 'Plain')}>
  <div class="stat-label"><span>${label}</span><span class="stat-icon">${icon(iconName)}</span></div>
  <div class="stat-value">${value}</div>
  <div class="stat-foot"><span class="stat-delta ${up ? 'up' : 'down'}">${icon(up ? 'arrowUp' : 'arrowDown')}${delta}</span><span>${note}</span></div>
  ${spark ? sparkline(spark, { color }) : ''}
</div>`
}

export function tabs(
  items: readonly (string | { label: string; count?: string })[],
  active = 0,
  variant: 'Segmented' | 'Underline' = 'Segmented',
): string {
  const tabsHtml = items
    .map((item, index) => {
      const { label, count } = typeof item === 'string' ? { label: item, count: undefined } : item
      return `<span class="tab${index === active ? ' is-active' : ''}">${label}${count ? `<span class="count">${count}</span>` : ''}</span>`
    })
    .join('')
  return `<div class="tabs${variant === 'Underline' ? ' tabs-line' : ''}" role="tablist" ${mark('Tabs', variant)}>${tabsHtml}</div>`
}

export function table({
  title,
  toolbar = '',
  head,
  rows,
  foot,
  variant = 'Default',
}: {
  title?: string
  toolbar?: string
  head: readonly { label: string; num?: boolean; width?: number }[]
  rows: readonly string[]
  foot?: string
  variant?: string
}): string {
  const top =
    title || toolbar
      ? `<div class="table-top">${title ? `<h3>${title}</h3>` : ''}<span class="spacer"></span>${toolbar}</div>`
      : ''
  const th = head
    .map(
      (cell) =>
        `<th${cell.num ? ' class="num"' : ''}${cell.width ? ` style="width:${cell.width}px"` : ''}>${cell.label}</th>`,
    )
    .join('')
  return `<div class="table-card" ${mark('Table', variant)}>${top}<table class="table"><thead><tr>${th}</tr></thead><tbody>${rows.join('')}</tbody></table>${foot ? `<div class="table-foot">${foot}</div>` : ''}</div>`
}

export const pager = (current: number, last: number) =>
  `<span class="pager"><span>${icon('chevronLeft')}</span>${[1, 2, 3]
    .map((page) => `<span${page === current ? ' class="is-active"' : ''}>${page}</span>`)
    .join('')}<span>…</span><span>${last}</span><span>${icon('chevronRight')}</span></span>`

const legendHtml = (items: readonly { label: string; color: string; dashed?: boolean }[]) =>
  `<div class="legend">${items
    .map((item) =>
      item.dashed
        ? `<span style="color:${item.color}"><i class="dash"></i><span style="color:var(--muted)">${item.label}</span></span>`
        : `<span><i style="background:${item.color}"></i>${item.label}</span>`,
    )
    .join('')}</div>`

function chartShell(variant: string, head: string, body: string, extra = ''): string {
  return `<div class="chart-card" ${mark('Chart', variant)}${extra}>${head}${body}</div>`
}

export function chartHead({
  title,
  subtitle,
  value,
  delta,
  up = true,
  right = '',
}: {
  title: string
  subtitle?: string
  value?: string
  delta?: string
  up?: boolean
  right?: string
}): string {
  const valueHtml = value
    ? `<div class="chart-value"><b>${value}</b>${delta ? `<span class="stat-delta ${up ? 'up' : 'down'}">${icon(up ? 'arrowUp' : 'arrowDown')}${delta}</span>` : ''}</div>`
    : ''
  return `<div class="chart-head"><div><h3>${title}</h3>${subtitle ? `<p>${subtitle}</p>` : ''}${valueHtml}</div>${right}</div>`
}

export function areaChartCard(options: {
  title: string
  subtitle?: string
  value?: string
  delta?: string
  up?: boolean
  legend?: readonly { label: string; color: string; dashed?: boolean }[]
  chart: Parameters<typeof areaChart>[0]
  right?: string
}): string {
  const right = options.right ?? (options.legend ? legendHtml(options.legend) : '')
  return chartShell('Area', chartHead({ ...options, right }), areaChart(options.chart))
}

export function barChartCard(options: {
  title: string
  subtitle?: string
  value?: string
  delta?: string
  up?: boolean
  right?: string
  chart: Parameters<typeof barChart>[0]
}): string {
  return chartShell('Bars', chartHead(options), barChart(options.chart))
}

export function donutCard({
  title,
  subtitle,
  segments,
  value,
  caption,
  size = 152,
  right = '',
}: {
  title: string
  subtitle?: string
  segments: readonly { label: string; value: number; color: string }[]
  value: string
  caption: string
  size?: number
  right?: string
}): string {
  const list = segments
    .map(
      (segment) =>
        `<div><i style="background:${segment.color}"></i>${segment.label}<b>${segment.value.toFixed(1)}%</b></div>`,
    )
    .join('')
  return chartShell(
    'Donut',
    chartHead({ title, ...(subtitle ? { subtitle } : {}), right }),
    `<div class="donut-row">${donut({ segments, size, value, caption })}<div class="donut-list">${list}</div></div>`,
  )
}

export function funnelCard({
  title,
  subtitle,
  steps,
  width,
  height = 150,
  right = '',
}: {
  title: string
  subtitle?: string
  steps: readonly { label: string; value: number; rate: string }[]
  width: number
  height?: number
  right?: string
}): string {
  const labels = steps
    .map(
      (step, index) =>
        `<div>${step.label}<b>${step.value.toLocaleString('en-US')}</b>${index ? `<em>${step.rate}</em>` : '<em style="color:var(--muted)">100%</em>'}</div>`,
    )
    .join('')
  return chartShell(
    'Funnel',
    chartHead({ title, ...(subtitle ? { subtitle } : {}), right }),
    `<div class="funnel-steps" style="grid-template-columns:repeat(${steps.length},1fr)">${labels}</div>${funnelChart({ steps, width, height })}`,
  )
}

/** Retention by weekly cohort: one row per cohort, shaded by the share still active. */
export function cohortCard({
  title,
  subtitle,
  cohorts,
  right = '',
}: {
  title: string
  subtitle?: string
  cohorts: readonly { week: string; size: string; values: readonly number[] }[]
  right?: string
}): string {
  let grid = '<span class="h c">Cohort</span>'
  for (let week = 0; week < 7; week++) grid += `<span class="h">W${week}</span>`
  for (const cohort of cohorts) {
    grid += `<span class="c">${cohort.week}</span>`
    for (let week = 0; week < 7; week++) {
      const value = cohort.values[week]
      if (value === undefined) {
        grid += '<span class="x"></span>'
        continue
      }
      const alpha = week === 0 ? 0.92 : 0.12 + (value / 50) * 0.7
      const ink = alpha > 0.55 ? '#fff' : 'var(--ink)'
      grid += `<span style="background:rgba(15,157,148,${alpha.toFixed(2)});color:${ink}">${value === 100 ? '100%' : `${value.toFixed(1)}`}</span>`
    }
  }
  return chartShell(
    'Cohort',
    chartHead({ title, ...(subtitle ? { subtitle } : {}), right }),
    `<div class="cohort">${grid}</div>`,
  )
}

// ——— Feedback ———

const ALERT_ICONS = {
  Info: 'info',
  Success: 'checkCircle',
  Warning: 'alert',
  Danger: 'xCircle',
} as const

export function alert(
  tone: keyof typeof ALERT_ICONS,
  title: string,
  body: string,
  { action, time }: { action?: string; time?: string } = {},
): string {
  return `<div class="alert alert-${tone.toLowerCase()}" role="status" ${mark('Alert', tone)}>${icon(ALERT_ICONS[tone])}<div class="alert-body"><strong>${title}</strong><span>${body}</span></div>${action ? `<a class="alert-action" href="#">${action}</a>` : ''}${time ? `<span class="alert-time">${time}</span>` : ''}</div>`
}

export function toast(text: string, { detail, action }: { detail?: string; action?: string } = {}) {
  return `<div class="toast" role="status" ${mark('Toast')}>${icon('checkCircle', 18, 'class="ok"')}<div>${text}${detail ? `<small>${detail}</small>` : ''}</div>${action ? `<span class="action">${action}</span>` : ''}</div>`
}

export function emptyState({
  iconName,
  title,
  body,
  action,
}: {
  iconName: IconName
  title: string
  body: string
  action?: string
}): string {
  return `<div class="empty" ${mark('EmptyState')}><span class="empty-icon">${icon(iconName)}</span><h4>${title}</h4><p>${body}</p>${action ?? ''}</div>`
}

// ——— Navigation ———

export function navbar({
  dark = false,
  active,
  actions,
}: {
  dark?: boolean
  active?: string
  actions?: string
} = {}): string {
  const links = ['Product', 'Solutions', 'Customers', 'Pricing', 'Docs']
    .map((link) => `<a href="#"${link === active ? ' class="is-active"' : ''}>${link}</a>`)
    .join('')
  const buttons =
    actions ??
    `${button('Sign in', { variant: 'Ghost' })}${button('Start free', { variant: dark ? 'Signal' : 'Primary' })}`
  return `<nav class="navbar${dark ? ' is-dark' : ''}" ${mark('Navbar', dark ? 'Dark' : 'Light')}><a class="logo" href="#">${LOGO_SVG}Orbit</a><div class="links">${links}</div><span class="spacer"></span><div class="actions">${buttons}</div></nav>`
}

const NAV: readonly { label: string; icon: IconName; count?: string; isNew?: boolean }[] = [
  { label: 'Overview', icon: 'overview' },
  { label: 'Reports', icon: 'chart', count: '24' },
  { label: 'Funnels', icon: 'funnel' },
  { label: 'Customers', icon: 'users', count: '12.4k' },
  { label: 'Alerts', icon: 'bell', count: '3', isNew: true },
]
const NAV_DATA: readonly { label: string; icon: IconName }[] = [
  { label: 'Events', icon: 'zap' },
  { label: 'Sources', icon: 'database' },
  { label: 'Settings', icon: 'settings' },
]

export function sidebar({
  active = 'Overview',
  workspace = 'Lumen Supply Co.',
  short = 'LS',
  user = 'Elena Marsh',
  role = 'Head of Growth',
}: {
  active?: string
  workspace?: string
  short?: string
  user?: string
  role?: string
} = {}): string {
  const item = (entry: { label: string; icon: IconName; count?: string; isNew?: boolean }) =>
    `<a class="nav-item${entry.label === active ? ' is-active' : ''}" href="#">${icon(entry.icon)}${entry.label}${entry.count ? `<span class="count${entry.isNew ? ' is-new' : ''}">${entry.count}</span>` : ''}</a>`
  return `<aside class="sidebar" ${mark('Sidebar')}>
  <a class="logo" href="#">${LOGO_SVG}Orbit</a>
  <div class="workspace"><span class="ws-mark">${short}</span><span>${workspace}<small>Growth plan</small></span>${icon('chevronDown')}</div>
  ${NAV.map(item).join('')}
  <div class="nav-section">Data</div>
  ${NAV_DATA.map(item).join('')}
  <div class="usage"><strong>8.2M</strong> of 10M events<div class="track"><i style="width:82%"></i></div>Resets Jan 1</div>
  <div class="sidebar-foot">${avatar(user, { size: 'sm' })}<span>${user}<small>${role}</small></span>${icon('more')}</div>
</aside>`
}

export function tabbar(active: 'Overview' | 'Reports' | 'Alerts' | 'Account') {
  const items: readonly { label: typeof active; icon: IconName; dot?: boolean }[] = [
    { label: 'Overview', icon: 'overview' },
    { label: 'Reports', icon: 'chart' },
    { label: 'Alerts', icon: 'bell', dot: true },
    { label: 'Account', icon: 'user' },
  ]
  return `<nav class="tabbar" ${mark('TabBar')}>${items
    .map(
      (entry) =>
        `<a class="tabbar-item${entry.label === active ? ' is-active' : ''}" href="#">${icon(entry.icon, 22)}${entry.label}${entry.dot ? '<span class="dot"></span>' : ''}</a>`,
    )
    .join('')}</nav>`
}

// ——— Marketing ———

export function pricingCard({
  featured = false,
  name,
  price,
  period = '/ month',
  description,
  features,
  cta,
  note,
}: {
  featured?: boolean
  name: string
  price: string
  period?: string
  description: string
  features: readonly string[]
  cta: string
  note?: string
}): string {
  return `<div class="pricing${featured ? ' is-featured' : ''}" ${mark('PricingCard', featured ? 'Featured' : 'Default')}>
  <div class="plan"><h3>${name}</h3>${featured ? badge('Most popular', 'Signal') : ''}</div>
  <p class="desc${featured ? ' muted' : ''}">${description}</p>
  <div class="price">${price}<small> ${period}</small></div>
  ${button(cta, { variant: featured ? 'Signal' : 'Secondary' })}
  <div class="rule"></div>
  <ul>${features.map((feature) => `<li>${feature}</li>`).join('')}</ul>
  ${note ? `<p class="hint${featured ? ' muted' : ''}">${note}</p>` : ''}
</div>`
}

const STARS = Array.from({ length: 5 }, () => icon('star', 15)).join('')

export function testimonial({
  quote,
  name,
  role,
  photo,
  large = false,
  metrics,
}: {
  quote: string
  name: string
  role: string
  photo?: number
  large?: boolean
  metrics?: readonly { value: string; label: string }[]
}): string {
  const metricsHtml = metrics
    ? `<div class="metric">${metrics.map((metric) => `<div><b>${metric.value}</b><span>${metric.label}</span></div>`).join('')}</div>`
    : ''
  return `<figure class="quote${large ? ' is-large' : ''}" ${mark('Testimonial', large ? 'Large' : 'Default')}>
  ${large ? '' : `<div class="stars">${STARS}</div>`}
  <blockquote>${quote}</blockquote>
  ${metricsHtml}
  <figcaption>${avatar(name, photo ? { photo } : {})}<span><strong>${name}</strong><small>${role}</small></span></figcaption>
</figure>`
}

export function featureCard({
  iconName,
  title,
  body,
  tone,
  more,
}: {
  iconName: IconName
  title: string
  body: string
  tone?: 'teal' | 'indigo' | 'amber'
  more?: string
}): string {
  return `<div class="feature is-boxed" ${mark('FeatureCard')}><span class="icon${tone ? ` ${tone}` : ''}">${icon(iconName, 20)}</span><h3>${title}</h3><p>${body}</p>${more ? `<a class="more" href="#">${more}${icon('arrowRight')}</a>` : ''}</div>`
}

export function accordion(items: readonly { q: string; a: string }[], open = 0): string {
  return `<div class="accordion" ${mark('Accordion')}>${items
    .map(
      (item, index) =>
        `<div class="acc-item"><div class="acc-q">${item.q}${icon(index === open ? 'x' : 'plus')}</div>${index === open ? `<p class="acc-a">${item.a}</p>` : ''}</div>`,
    )
    .join('')}</div>`
}
