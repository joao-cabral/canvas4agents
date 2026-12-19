// The numbers behind Orbit's screens: one fictional workspace (Lumen Supply Co., an online store
// for home goods) over Nov 19 – Dec 18, 2026, so every chart and table tells the same story.
import { noise, series } from './charts.js'

export const WORKSPACE = { name: 'Lumen Supply Co.', short: 'LS', plan: 'Growth plan' }
export const PERIOD = 'Nov 19 – Dec 18, 2026'

const DAYS = 30
const START = Date.UTC(2026, 10, 19)
const day = (index: number) => new Date(START + index * 86_400_000)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const dayLabel = (index: number) =>
  `${MONTHS[day(index).getUTCMonth()]} ${day(index).getUTCDate()}`
export const weekdayLabel = (index: number) =>
  `${WEEKDAYS[day(index).getUTCDay()]}, ${dayLabel(index)}`

/** Scales values so they add up to `total`. */
function toTotal(values: readonly number[], total: number): number[] {
  const sum = values.reduce((a, b) => a + b, 0)
  return values.map((value) => (value / sum) * total)
}

// Black Friday is Nov 27, 2026 (index 8) and Cyber Monday Nov 30 (index 11).
const shape = Array.from({ length: DAYS }, (_, index) => {
  const weekend = [0, 6].includes(day(index).getUTCDay()) ? 0.86 : 1
  const peak =
    index === 8
      ? 1.95
      : index === 7 || index === 9
        ? 1.32
        : index === 11
          ? 1.62
          : index === 10
            ? 1.15
            : 1
  const december = index > 21 ? 1 + (index - 21) * 0.025 : 1
  return (1 + index * 0.006) * weekend * peak * december * (1 + noise(7, index) * 0.06)
})

export const REVENUE_TOTAL = 482_190
export const REVENUE = toTotal(shape, REVENUE_TOTAL)
export const REVENUE_PREVIOUS = toTotal(
  series(11, DAYS, { base: 100, trend: 0.08, wave: 0.05, jitter: 0.07 }),
  428_760,
)
export const REVENUE_PEAK = 8

export const money = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`
export const kilo = (value: number) => (value === 0 ? '$0' : `$${Math.round(value / 1000)}k`)

export const X_LABELS = [0, 5, 10, 15, 20, 25, 29].map((index) => ({
  index,
  label: dayLabel(index),
}))

export const STATS = [
  {
    label: 'Revenue',
    value: '$482,190',
    delta: '12.4%',
    up: true,
    note: 'vs. $428,760',
    icon: 'chart',
    color: 'var(--teal)',
    spark: REVENUE,
  },
  {
    label: 'Active users',
    value: '38,214',
    delta: '6.1%',
    up: true,
    note: 'vs. 36,018',
    icon: 'users',
    color: 'var(--indigo)',
    spark: series(3, 30, { base: 100, trend: 0.12, wave: 0.06 }),
  },
  {
    label: 'Conversion rate',
    value: '3.42%',
    delta: '0.31 pt',
    up: false,
    note: 'vs. 3.73%',
    icon: 'target',
    color: 'var(--red)',
    spark: series(5, 30, { base: 100, trend: -0.1, wave: 0.05 }),
  },
  {
    label: 'Avg. order value',
    value: '$109.81',
    delta: '2.8%',
    up: true,
    note: 'vs. $106.82',
    icon: 'layers',
    color: 'var(--amber)',
    spark: series(9, 30, { base: 100, trend: 0.05, wave: 0.03, jitter: 0.05 }),
  },
] as const

export const FUNNEL = [
  { label: 'Visited', value: 128_400, rate: '100%' },
  { label: 'Product view', value: 61_230, rate: '47.7%' },
  { label: 'Added to cart', value: 14_870, rate: '24.3%' },
  { label: 'Checkout', value: 7_912, rate: '53.2%' },
  { label: 'Purchased', value: 4_391, rate: '55.5%' },
] as const

export const CHANNELS = [
  { label: 'Organic search', value: 34.9, color: 'var(--teal)' },
  { label: 'Direct', value: 23.3, color: 'var(--indigo)' },
  { label: 'Email', value: 14.9, color: 'var(--signal)' },
  { label: 'Paid social', value: 10.0, color: 'var(--amber)' },
  { label: 'Other', value: 16.9, color: '#c9c6bc' },
] as const

export const COHORTS = [
  { week: 'Oct 26', size: '2,184', values: [100, 41.2, 33.8, 29.6, 27.1, 25.9, 24.8] },
  { week: 'Nov 2', size: '2,307', values: [100, 43.5, 35.1, 31.0, 28.4, 27.0] },
  { week: 'Nov 9', size: '2,251', values: [100, 42.0, 34.6, 30.2, 28.9] },
  { week: 'Nov 16', size: '2,618', values: [100, 45.8, 37.9, 33.4] },
  { week: 'Nov 23', size: '4,102', values: [100, 38.1, 30.7] },
  { week: 'Nov 30', size: '3,476', values: [100, 44.9] },
  { week: 'Dec 7', size: '2,893', values: [100] },
] as const

export type SourceRow = {
  name: string
  detail: string
  icon: 'globe' | 'link' | 'mail' | 'users' | 'star' | 'zap'
  sessions: string
  signups: string
  conversion: string
  revenue: string
  trend: number[]
  status: { label: string; tone: 'Success' | 'Neutral' | 'Danger' | 'Info' | 'Warning' }
}

export const SOURCES: SourceRow[] = [
  {
    name: 'Organic search',
    detail: 'google.com, bing.com',
    icon: 'globe',
    sessions: '48,210',
    signups: '3,902',
    conversion: '4.12%',
    revenue: '$168,420',
    trend: series(21, 14, { base: 100, trend: 0.3, jitter: 0.06 }),
    status: { label: 'Growing', tone: 'Success' },
  },
  {
    name: 'Direct',
    detail: 'Typed or bookmarked',
    icon: 'link',
    sessions: '31,870',
    signups: '2,214',
    conversion: '3.61%',
    revenue: '$112,305',
    trend: series(22, 14, { base: 100, trend: 0.02, jitter: 0.07 }),
    status: { label: 'Stable', tone: 'Neutral' },
  },
  {
    name: 'Newsletter',
    detail: 'December gift guide',
    icon: 'mail',
    sessions: '12,904',
    signups: '1,488',
    conversion: '5.84%',
    revenue: '$71,960',
    trend: series(23, 14, { base: 100, trend: 0.45, jitter: 0.1 }),
    status: { label: 'Growing', tone: 'Success' },
  },
  {
    name: 'Paid social',
    detail: 'Instagram, Pinterest',
    icon: 'users',
    sessions: '18,332',
    signups: '941',
    conversion: '2.03%',
    revenue: '$48,115',
    trend: series(24, 14, { base: 100, trend: -0.32, jitter: 0.06 }),
    status: { label: 'Declining', tone: 'Danger' },
  },
  {
    name: 'Product Hunt',
    detail: 'Launch on Dec 2',
    icon: 'star',
    sessions: '6,419',
    signups: '702',
    conversion: '4.40%',
    revenue: '$29,870',
    trend: [12, 14, 13, 96, 100, 71, 52, 44, 41, 37, 35, 36, 33, 31],
    status: { label: 'New', tone: 'Info' },
  },
  {
    name: 'Affiliates',
    detail: 'Kestrel Home partners',
    icon: 'zap',
    sessions: '4,108',
    signups: '311',
    conversion: '3.12%',
    revenue: '$21,640',
    trend: series(26, 14, { base: 100, trend: -0.05, jitter: 0.08 }),
    status: { label: 'Stable', tone: 'Neutral' },
  },
]

export type Customer = {
  name: string
  email: string
  company: string
  plan: 'Starter' | 'Growth' | 'Scale'
  mrr: string
  seats: number
  lastSeen: string
  health: { label: string; tone: 'Success' | 'Warning' | 'Danger' | 'Info' | 'Neutral' }
  score: number
  photo?: number
}

export const CUSTOMERS: Customer[] = [
  {
    name: 'Amara Okafor',
    email: 'amara@brightline.studio',
    company: 'Brightline Studio',
    plan: 'Scale',
    mrr: '$2,480',
    seats: 42,
    lastSeen: '2 min ago',
    health: { label: 'Healthy', tone: 'Success' },
    score: 92,
    photo: 47,
  },
  {
    name: 'Lukas Brandt',
    email: 'lukas.b@kestrel-labs.io',
    company: 'Kestrel Labs',
    plan: 'Growth',
    mrr: '$790',
    seats: 12,
    lastSeen: '18 min ago',
    health: { label: 'Healthy', tone: 'Success' },
    score: 88,
  },
  {
    name: 'Sofia Marín',
    email: 'sofia@copperleaf.co',
    company: 'Copperleaf',
    plan: 'Growth',
    mrr: '$640',
    seats: 9,
    lastSeen: '1 h ago',
    health: { label: 'At risk', tone: 'Danger' },
    score: 34,
    photo: 45,
  },
  {
    name: 'Kenji Watanabe',
    email: 'kenji@parallax-robotics.com',
    company: 'Parallax Robotics',
    plan: 'Scale',
    mrr: '$3,120',
    seats: 58,
    lastSeen: '3 h ago',
    health: { label: 'Healthy', tone: 'Success' },
    score: 81,
  },
  {
    name: 'Ruth Abebe',
    email: 'ruth.abebe@halcyonhealth.org',
    company: 'Halcyon Health',
    plan: 'Scale',
    mrr: '$4,960',
    seats: 120,
    lastSeen: '4 h ago',
    health: { label: 'Expanding', tone: 'Info' },
    score: 95,
  },
  {
    name: 'Mateo Rossi',
    email: 'mateo@fieldcraft.shop',
    company: 'Fieldcraft Outdoor',
    plan: 'Growth',
    mrr: '$790',
    seats: 11,
    lastSeen: 'Yesterday',
    health: { label: 'Needs attention', tone: 'Warning' },
    score: 58,
    photo: 12,
  },
  {
    name: 'Noor Haddad',
    email: 'noor@meridianfreight.com',
    company: 'Meridian Freight',
    plan: 'Growth',
    mrr: '$1,180',
    seats: 18,
    lastSeen: 'Yesterday',
    health: { label: 'Healthy', tone: 'Success' },
    score: 77,
  },
  {
    name: 'Grace Liu',
    email: 'grace@saltmarsh.coffee',
    company: 'Saltmarsh Coffee',
    plan: 'Starter',
    mrr: '$49',
    seats: 3,
    lastSeen: 'Dec 15',
    health: { label: 'Trial', tone: 'Neutral' },
    score: 64,
  },
  {
    name: 'Oliver Grant',
    email: 'o.grant@tidewater.bank',
    company: 'Tidewater Bank',
    plan: 'Scale',
    mrr: '$2,860',
    seats: 47,
    lastSeen: 'Dec 14',
    health: { label: 'At risk', tone: 'Danger' },
    score: 29,
    photo: 59,
  },
  {
    name: 'Ana Sousa',
    email: 'ana@alderandash.com',
    company: 'Alder & Ash',
    plan: 'Starter',
    mrr: '$49',
    seats: 2,
    lastSeen: 'Dec 12',
    health: { label: 'Healthy', tone: 'Success' },
    score: 73,
  },
  {
    name: 'Daniel Kim',
    email: 'dkim@northpass.app',
    company: 'Northpass',
    plan: 'Growth',
    mrr: '$1,020',
    seats: 15,
    lastSeen: 'Dec 11',
    health: { label: 'Needs attention', tone: 'Warning' },
    score: 52,
  },
  {
    name: 'Freya Lindqvist',
    email: 'freya@harborline.se',
    company: 'Harborline',
    plan: 'Growth',
    mrr: '$790',
    seats: 10,
    lastSeen: 'Dec 9',
    health: { label: 'Churning', tone: 'Danger' },
    score: 18,
  },
]
