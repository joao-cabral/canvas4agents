// The "Landing" file: Orbit's marketing site, on desktop and on a phone.
import { CUSTOMER_LOGOS, orbitRings, wordmark } from '../art.js'
import {
  accordion,
  alert,
  areaChartCard,
  badge,
  button,
  featureCard,
  funnelCard,
  input,
  navbar,
  pricingCard,
  sidebar,
  statCard,
  tabs,
  testimonial,
  toast,
} from '../components.js'
import { kilo, PERIOD, REVENUE, REVENUE_PREVIOUS, STATS, X_LABELS } from '../data.js'
import { icon } from '../icons.js'
import { LOGO_SVG, orbitPage } from '../orbit.js'
import { APP_CSS, channelsCard, revenueCard, statCards } from './app.js'

const LANDING_CSS = `
body { position: relative; }
.section { padding: 120px 0; }
.center { text-align: center; }
.head-center { display: flex; flex-direction: column; align-items: center; gap: 16px; text-align: center; max-width: 720px; margin: 0 auto 56px; }
.head-split { display: grid; grid-template-columns: 1.1fr 1fr; gap: 64px; align-items: end; margin-bottom: 56px; }
.head-split .stack { gap: 16px; }

/* Hero */
.top { position: relative; }
.top::before { content: ''; position: absolute; inset: 0; background: radial-gradient(60% 50% at 50% 0%, rgba(255, 90, 31, .10), transparent 70%), radial-gradient(40% 40% at 85% 30%, rgba(76, 91, 212, .07), transparent 70%); pointer-events: none; }
.top > * { position: relative; }
.hero { padding: 72px 0 0; }
.hero .container { position: relative; display: flex; flex-direction: column; align-items: center; text-align: center; }
.announce { display: inline-flex; align-items: center; gap: 10px; height: 34px; padding: 0 14px 0 6px; border-radius: 999px; background: var(--surface); border: 1px solid var(--line); box-shadow: 0 1px 2px rgba(21, 23, 28, .05); font-size: 13px; color: var(--ink-2); text-decoration: none; }
.announce svg { width: 14px; height: 14px; color: var(--muted); }
.hero .container > h1 { margin-top: 28px; font-size: 72px; max-width: 1080px; letter-spacing: -.045em; line-height: 1; }
.hero .container > h1 em { font-style: normal; color: var(--signal); }
.hero .container > .lead { margin-top: 24px; max-width: 600px; }
.hero .ctas { display: flex; gap: 12px; margin-top: 36px; }
.hero .fine { margin-top: 18px; font: 400 12.5px var(--mono); color: var(--muted); display: flex; gap: 18px; }
.hero .fine span { display: inline-flex; align-items: center; gap: 6px; }
.hero .fine svg { width: 14px; height: 14px; color: var(--teal); }

/* Product shot */
.shot-wrap { position: relative; margin-top: 64px; padding: 0 60px; }
.shot { width: 1240px; margin: 0 auto; border-radius: 18px; background: #fff; border: 1px solid var(--line); box-shadow: 0 2px 4px rgba(21,23,28,.04), 0 30px 80px -20px rgba(21,23,28,.28), 0 0 0 8px rgba(255,255,255,.55); overflow: hidden; height: 720px; position: relative; }
.shot::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 160px; background: linear-gradient(to bottom, rgba(246,245,241,0), var(--paper)); }
.shot .chrome { height: 40px; display: flex; align-items: center; gap: 8px; padding: 0 16px; background: #fbfaf7; border-bottom: 1px solid var(--line); }
.shot .chrome i { width: 11px; height: 11px; border-radius: 50%; background: #e3e1da; }
.shot .chrome .url { margin: 0 auto; height: 24px; padding: 0 14px; display: inline-flex; align-items: center; gap: 6px; border-radius: 6px; background: var(--sunken); font: 400 12px var(--mono); color: var(--muted); }
.shot .chrome .url svg { width: 12px; height: 12px; }
.shot .frame { display: flex; background: var(--paper); height: 100%; }
.shot .frame .main { padding: 22px 26px; gap: 16px; }
.shot .frame .page-head h1 { font-size: 24px; }

/* Logos */
.logos { padding: 56px 0 24px; }
.logos p { text-align: center; font-size: 14px; color: var(--muted); }
.logo-row { display: flex; justify-content: space-between; align-items: center; margin-top: 28px; color: #7d818b; }
.wordmark { display: inline-flex; align-items: center; gap: 9px; font-size: 19px; color: #6f737d; }

/* Features */
.feature-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }

/* How it works */
.how { background: var(--night); color: #e9eaee; border-radius: 32px; margin: 0 24px; padding: 112px 0; position: relative; overflow: hidden; }
.how { background: radial-gradient(circle at 88% 0%, rgba(255, 90, 31, .2), transparent 42%), var(--night); }
.how .lead { color: #9aa0ad; }
.how .container { position: relative; }
.how h2 { color: #fff; }
.how .eyebrow { color: #ff8a5c; }
.steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 40px; margin-bottom: 64px; }
.step { border-top: 1px solid var(--night-line); padding-top: 22px; display: flex; flex-direction: column; gap: 8px; }
.step .n { font: 500 13px var(--mono); color: #ff8a5c; }
.step h3 { color: #fff; font-size: 19px; }
.step p { color: #9aa0ad; font-size: 15px; }
.showcase { display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; padding: 16px; border-radius: 24px; background: rgba(255,255,255,.04); border: 1px solid var(--night-line); color: var(--ink); }
.showcase .side { display: flex; flex-direction: column; gap: 16px; }
.why { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 20px; display: flex; flex-direction: column; gap: 14px; }
.why h3 { font-size: 15px; }
.why .row-bar { display: grid; grid-template-columns: 110px 1fr 56px; align-items: center; gap: 12px; font-size: 13px; color: var(--ink-2); }
.why .row-bar .bar { height: 8px; border-radius: 4px; background: var(--sunken); overflow: hidden; }
.why .row-bar .bar i { display: block; height: 100%; border-radius: 4px; }
.why .row-bar b { font: 500 12px var(--mono); text-align: right; }
.why .why-foot { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); padding-top: 12px; border-top: 1px solid var(--line); }
.why .why-foot svg { width: 14px; height: 14px; color: var(--signal); }
.showcase .toast { width: 100%; background: #1c212b; border: 1px solid var(--night-line); color: #fff; }
.metrics { display: grid; grid-template-columns: repeat(4, 1fr); margin-top: 72px; border-top: 1px solid var(--night-line); }
.metrics div { padding: 28px 24px 0 0; display: flex; flex-direction: column; gap: 6px; }
.metrics b { font: 500 44px/1 var(--mono); letter-spacing: -.04em; color: #fff; }
.metrics span { color: #9aa0ad; font-size: 14px; }

/* Testimonials */
.voices { display: grid; grid-template-columns: 1.25fr 1fr; gap: 16px; }
.voices .quote.is-large blockquote { font-size: 34px; line-height: 1.25; }
.voices .col { display: flex; flex-direction: column; gap: 16px; }

/* Pricing */
.plans { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; align-items: start; }
.plans .is-featured { margin-top: -12px; }
.plans-note { margin-top: 28px; text-align: center; font-size: 14px; color: var(--muted); display: flex; justify-content: center; gap: 28px; }
.plans-note span { display: inline-flex; align-items: center; gap: 8px; }
.plans-note svg { width: 15px; height: 15px; color: var(--teal); }

/* FAQ */
.faq { display: grid; grid-template-columns: 1fr 1.6fr; gap: 80px; }
.faq .stack { gap: 16px; align-items: flex-start; }

/* Final call to action */
.cta-panel { position: relative; overflow: hidden; border-radius: 32px; background: var(--night); color: #fff; padding: 88px 80px; display: grid; grid-template-columns: 1.1fr 1fr; align-items: center; }
.cta-panel h2 { font-size: 56px; color: #fff; max-width: 13ch; letter-spacing: -.04em; }
.cta-panel .lead { color: #9aa0ad; margin-top: 18px; max-width: 30em; }
.cta-panel .ctas { display: flex; gap: 12px; margin-top: 32px; }
.cta-panel .btn-secondary { background: transparent; color: #fff; border-color: #3a4050; }
.cta-panel .art { position: absolute; right: -40px; top: 50%; transform: translateY(-50%); }

/* Footer */
.footer { padding: 88px 0 40px; }
.footer .top { display: grid; grid-template-columns: 1.6fr repeat(4, 1fr); gap: 40px; }
.footer .brand { display: flex; flex-direction: column; gap: 14px; align-items: flex-start; }
.footer .brand p { color: var(--muted); font-size: 14px; max-width: 28ch; }
.footer .brand .field { width: 300px; margin-top: 8px; }
.footer .links h4 { font-size: 13px; margin-bottom: 14px; }
.footer .links a { display: block; font-size: 14px; color: var(--muted); text-decoration: none; padding: 5px 0; }
.footer .bottom { display: flex; align-items: center; gap: 24px; margin-top: 72px; padding-top: 24px; border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); }
.footer .bottom .spacer { flex: 1; }
.footer .status { display: inline-flex; align-items: center; gap: 8px; }
.footer .status i { width: 8px; height: 8px; border-radius: 50%; background: var(--green); box-shadow: 0 0 0 3px var(--green-soft); }
`

const FEATURES = [
  {
    iconName: 'zap',
    title: 'Live dashboards',
    body: 'Events land in under two seconds. Every chart updates while you watch: no refresh, no sampling, no nightly batch.',
  },
  {
    iconName: 'bell',
    tone: 'amber',
    title: 'Alerts that explain',
    body: 'Orbit spots the anomaly and names the segment behind it: the country, the campaign or the release that moved it.',
  },
  {
    iconName: 'funnel',
    tone: 'teal',
    title: 'Funnels and cohorts',
    body: 'Build a funnel from any events in seconds, see who drops off at each step, then follow them as a cohort.',
  },
  {
    iconName: 'target',
    tone: 'indigo',
    title: 'Revenue attribution',
    body: 'Tie every dollar to the channel, campaign and page that earned it, with first-touch, last-touch or data-driven models.',
  },
  {
    iconName: 'database',
    title: 'Warehouse sync',
    body: 'Two-way sync with Snowflake, BigQuery and Postgres. Your data stays yours and stays queryable in plain SQL.',
  },
  {
    iconName: 'shield',
    tone: 'teal',
    title: 'Private by design',
    body: 'Cookieless tracking, EU or US data residency and SOC 2 Type II. Ready for GDPR and CCPA from the first event.',
  },
] as const

const FAQ = [
  {
    q: 'How long does it take to set up Orbit?',
    a: 'Most teams send their first events in under 10 minutes with the JavaScript snippet or one of 40+ integrations. History comes in from a CSV, your warehouse or the analytics tool you use today.',
  },
  {
    q: 'Does Orbit use cookies?',
    a: 'No. Orbit counts visitors without cookies or fingerprinting by default, so most sites need no consent banner for it. Signed-in users are tracked by the ID you send.',
  },
  {
    q: 'What happens if I go over my event limit?',
    a: 'Nothing breaks. We keep collecting, let you know at 80% and 100%, and you can move up a plan or buy an event pack. We never drop your data.',
  },
  {
    q: 'Can my data stay in the EU?',
    a: 'Yes. On Growth and Scale, choose Frankfurt or Virginia when you create a workspace; data never leaves that region.',
  },
  {
    q: 'Do you have discounts for startups and nonprofits?',
    a: 'Startups under two years old and registered nonprofits get 50% off Growth for the first year.',
  },
  {
    q: 'Can I cancel at any time?',
    a: 'Yes, from Settings, in two clicks. Export everything as CSV or Parquet before you go.',
  },
]

const PLANS = [
  {
    name: 'Starter',
    price: '$0',
    period: 'free forever',
    description: 'For side projects and young teams finding their first metrics.',
    features: ['1M events a month', '3 dashboards', '30-day history', 'Community support'],
    cta: 'Start for free',
  },
  {
    featured: true,
    name: 'Growth',
    price: '$79',
    description: 'For teams that run on their numbers every day.',
    features: [
      '10M events a month',
      'Unlimited dashboards and funnels',
      'Anomaly alerts with root cause',
      'Snowflake and BigQuery sync',
      '2-year history',
    ],
    cta: 'Start 14-day trial',
    note: 'Billed monthly. Cancel any time.',
  },
  {
    name: 'Scale',
    price: '$349',
    description: 'For companies with many products, teams and regions.',
    features: [
      '100M events a month',
      'SSO, SCIM and audit log',
      'EU or US data residency',
      '99.99% uptime SLA',
      'A dedicated success manager',
    ],
    cta: 'Talk to sales',
  },
]

const VOICES = {
  large: {
    quote:
      'We used to hear about a broken checkout from support tickets, a day late. Now Orbit tells us within minutes, and which release caused it.',
    name: 'Priya Raman',
    role: 'VP Growth, Brightline Studio',
    photo: 32,
    large: true,
    metrics: [
      { value: '−38%', label: 'time to detect issues' },
      { value: '+21%', label: 'trial to paid in two quarters' },
    ],
  },
  others: [
    {
      quote:
        'We replaced three tools and a pile of SQL with Orbit. Product managers build their own funnels now, and the warehouse sync means the data never leaves our stack.',
      name: 'Tomás Ferreira',
      role: 'CTO, Kestrel Labs',
      photo: 13,
    },
    {
      quote:
        'EU residency and the cookieless mode got us through legal review in a week. The dashboards got us through the board meeting.',
      name: 'Hannah Weiss',
      role: 'Head of Data, Halcyon Health',
      photo: 44,
    },
  ],
}

const productShot = () => `<div class="shot">
  <div class="chrome"><i></i><i></i><i></i><span class="url">${icon('lock')}app.orbit.so/lumen/overview</span></div>
  <div class="frame">
    ${sidebar({ active: 'Overview' })}
    <div class="main">
      <div class="page-head"><div><h1>Overview</h1></div><span class="spacer"></span>${tabs(['7 days', '30 days', '90 days'], 1)}${button(PERIOD, { variant: 'Small', iconLeft: 'calendar' })}${button('Share', { variant: 'Primary', size: 'sm', iconLeft: 'share' })}</div>
      <div class="grid-4">${statCards()}</div>
      <div class="grid-main">${revenueCard(573, 250)}${channelsCard()}</div>
    </div>
  </div>
</div>`

const GERMANY = [
  { label: 'Visited', value: 18_240, rate: '100%' },
  { label: 'Product view', value: 8_610, rate: '47.2%' },
  { label: 'Added to cart', value: 2_055, rate: '23.9%' },
  { label: 'Checkout', value: 1_092, rate: '53.1%' },
  { label: 'Purchased', value: 412, rate: '37.7%' },
]

const whyCard = () => `<div class="why">
  <div class="row" style="justify-content:space-between"><h3>Why it moved</h3>${badge('Root cause found', 'Signal')}</div>
  <p style="font-size:13px;color:var(--muted)">Checkout conversion in Germany, Dec 18 vs. the 4 weeks before</p>
  ${[
    { label: 'Payment step', value: '−41%', width: 82, color: 'var(--red)' },
    { label: 'Shipping step', value: '−6%', width: 14, color: 'var(--amber)' },
    { label: 'Cart', value: '−2%', width: 6, color: '#c9c6bc' },
    { label: 'Other countries', value: '+1%', width: 4, color: 'var(--teal)' },
  ]
    .map(
      (row) =>
        `<div class="row-bar"><span>${row.label}</span><span class="bar"><i style="width:${row.width}%;background:${row.color}"></i></span><b>${row.value}</b></div>`,
    )
    .join('')}
  <div class="why-foot">${icon('sparkle')}Started 08:40 CET, 4 minutes after release <span class="mono" style="color:var(--ink)">web-2026.12.18.2</span></div>
</div>`

export function landing(): string {
  const body = `<div class="top">
${navbar({ active: 'Product' })}
<header class="hero">
  <div class="container">
    <a class="announce" href="#">${badge('New', 'Signal')}Orbit 3.0: alerts that explain themselves${icon('arrowRight')}</a>
    <h1>See what moved your numbers, <em>the minute</em> it moves.</h1>
    <p class="lead">Orbit turns product, revenue and marketing events into live dashboards, funnels and alerts that tell you why a number changed, not just that it did.</p>
    <div class="ctas">${button('Start free trial', { variant: 'Large', iconRight: 'arrowRight' })}${button('Book a demo', { variant: 'Secondary', size: 'lg', iconLeft: 'play' })}</div>
    <p class="fine"><span>${icon('check')}14-day trial</span><span>${icon('check')}No card required</span><span>${icon('check')}SOC 2 Type II</span></p>
  </div>
  <div class="shot-wrap">${productShot()}</div>
</header>
</div>
<section class="logos">
  <div class="container">
    <p>Trusted by 4,800+ teams that run on their numbers</p>
    <div class="logo-row">${CUSTOMER_LOGOS.map(wordmark).join('')}</div>
  </div>
</section>
<section class="section" id="product">
  <div class="container">
    <div class="head-split">
      <div class="stack"><span class="eyebrow">Product</span><h2>One place for every metric, and the reason behind it.</h2></div>
      <p class="lead">Stop stitching together a tracking tool, a BI tool and a spreadsheet. Orbit collects, models and explains your data in one workspace your whole team can read.</p>
    </div>
    <div class="feature-grid">${FEATURES.map((feature) => featureCard({ ...feature, more: 'Learn more' })).join('')}</div>
  </div>
</section>
<section class="how">
  <div class="container">
    <div class="head-split">
      <div class="stack"><span class="eyebrow">How it works</span><h2>From raw events to a decision in three steps.</h2></div>
      <p class="lead">Orbit watches every metric against its own history, so you hear about what changed before your customers notice.</p>
    </div>
    <div class="steps">
      <div class="step"><span class="n">01</span><h3>Connect your sources</h3><p>Add the snippet or connect your store, billing system, CRM and warehouse. Events stream in within minutes.</p></div>
      <div class="step"><span class="n">02</span><h3>Watch every metric</h3><p>Orbit learns each metric's normal range by hour, weekday and season, and flags what falls outside it.</p></div>
      <div class="step"><span class="n">03</span><h3>Act on the cause</h3><p>Every alert arrives with the segment that moved it, sent to Slack, email or your on-call tool.</p></div>
    </div>
    <div class="showcase">
      ${funnelCard({ title: 'Checkout funnel · Germany', subtitle: 'Today, compared to the last 4 weeks', steps: GERMANY, width: 620, height: 292, right: badge('−18% today', 'Danger') })}
      <div class="side">
        ${alert('Danger', 'Checkout conversion −18% in Germany', ' 612 sessions hit a timeout on the payment step since 08:40 CET.', { time: '09:12' })}
        ${whyCard()}
        ${toast('Alert sent to #growth-alerts', { detail: 'Elena and 4 others were notified', action: 'View' })}
      </div>
    </div>
    <div class="metrics">
      <div><b>2.4B</b><span>events processed a day</span></div>
      <div><b>&lt;2s</b><span>from event to chart</span></div>
      <div><b>99.99%</b><span>uptime across 2026</span></div>
      <div><b>4,800+</b><span>teams on Orbit</span></div>
    </div>
  </div>
</section>
<section class="section">
  <div class="container">
    <div class="head-center"><span class="eyebrow">Customers</span><h2>Teams that stopped guessing.</h2></div>
    <div class="voices">
      ${testimonial(VOICES.large)}
      <div class="col">${VOICES.others.map((voice) => testimonial(voice)).join('')}</div>
    </div>
  </div>
</section>
<section class="section" id="pricing" style="padding-top:24px">
  <div class="container">
    <div class="head-center"><span class="eyebrow">Pricing</span><h2>Simple pricing that grows with you.</h2><p class="lead">Unlimited seats on every plan. Pay for events, not for people.</p>${tabs(['Monthly', 'Yearly · save 20%'], 0)}</div>
    <div class="plans">${PLANS.map((plan) => pricingCard(plan)).join('')}</div>
    <div class="plans-note"><span>${icon('check')}Unlimited seats</span><span>${icon('check')}Every integration included</span><span>${icon('check')}Prices in USD, taxes extra</span></div>
  </div>
</section>
<section class="section" style="padding-top:40px">
  <div class="container faq">
    <div class="stack"><span class="eyebrow">FAQ</span><h2>Questions, answered.</h2><p class="lead" style="font-size:17px">Can't find what you need? Our team answers in under two hours on weekdays.</p>${button('Contact support', { variant: 'Secondary', iconLeft: 'message' })}</div>
    ${accordion(FAQ)}
  </div>
</section>
<section style="padding: 0 24px">
  <div class="cta-panel">
    <div>
      <h2>Start seeing why, not just what.</h2>
      <p class="lead">Set up in ten minutes, keep your data where it lives, and get your first explained alert this week.</p>
      <div class="ctas">${button('Start free trial', { variant: 'Large', iconRight: 'arrowRight' })}${button('Book a demo', { variant: 'Secondary', size: 'lg' })}</div>
    </div>
    <div class="art">${orbitRings({ size: 560, id: 'cta' })}</div>
  </div>
</section>
<footer class="footer">
  <div class="container">
    <div class="top">
      <div class="brand"><a class="logo" href="#">${LOGO_SVG}Orbit</a><p>Analytics that explains itself. Made in Lisbon and Toronto.</p>${input({ label: 'Product updates, once a month', placeholder: 'you@company.com', iconLeft: 'mail' })}</div>
      ${[
        ['Product', ['Dashboards', 'Funnels', 'Alerts', 'Attribution', 'Integrations']],
        ['Company', ['About', 'Customers', 'Careers', 'Blog', 'Press kit']],
        ['Resources', ['Documentation', 'API reference', 'Changelog', 'Status', 'Security']],
        ['Legal', ['Privacy', 'Terms', 'Data processing', 'Cookie-free policy']],
      ]
        .map(
          ([title, links]) =>
            `<div class="links"><h4>${title}</h4>${(links as string[]).map((link) => `<a href="#">${link}</a>`).join('')}</div>`,
        )
        .join('')}
    </div>
    <div class="bottom"><span>© 2026 Orbit Analytics, Inc.</span><span class="spacer"></span><span class="status"><i></i>All systems operational</span><span>English (US)</span></div>
  </div>
</footer>`
  return orbitPage({
    title: 'Orbit · Analytics that explains itself',
    css: APP_CSS + LANDING_CSS,
    body,
  })
}

// ——— Mobile ———

const MOBILE_CSS = `
body { position: relative; overflow-x: hidden; }
.navbar { padding: 0 20px; height: 64px; }
.navbar .links, .navbar .actions .btn-ghost { display: none; }
.m-hero { padding: 36px 20px 0; position: relative; }
.m-hero::before { content: ''; position: absolute; inset: 0; background: radial-gradient(80% 40% at 50% 0%, rgba(255, 90, 31, .12), transparent 70%); pointer-events: none; }
.m-hero > * { position: relative; }
.announce { display: inline-flex; align-items: center; gap: 8px; height: 30px; padding: 0 12px 0 5px; border-radius: 999px; background: var(--surface); border: 1px solid var(--line); font-size: 12px; color: var(--ink-2); text-decoration: none; }
.m-hero h1 { font-size: 44px; letter-spacing: -.045em; line-height: 1; margin-top: 20px; }
.m-hero h1 em { font-style: normal; color: var(--signal); }
.m-hero .lead { font-size: 17px; margin-top: 16px; }
.m-hero .ctas { display: flex; flex-direction: column; gap: 10px; margin-top: 28px; }
.m-hero .ctas .btn { width: 100%; }
.m-hero .fine { margin-top: 14px; font: 400 12px var(--mono); color: var(--muted); text-align: center; }
.m-shot { margin: 36px 0 0; padding: 14px; border-radius: 22px; background: var(--sunken); border: 1px solid var(--line); display: flex; flex-direction: column; gap: 12px; box-shadow: 0 30px 60px -30px rgba(21,23,28,.3); }
.m-logos { padding: 48px 20px 8px; }
.m-logos p { text-align: center; font-size: 13px; color: var(--muted); }
.m-logos .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 22px 12px; margin-top: 22px; justify-items: center; }
.wordmark { display: inline-flex; align-items: center; gap: 8px; font-size: 17px; color: #6f737d; }
.m-section { padding: 64px 20px 0; display: flex; flex-direction: column; gap: 16px; }
.m-section h2 { font-size: 32px; letter-spacing: -.035em; }
.m-section .lead { font-size: 16px; }
.quote.is-large { padding: 28px; }
.quote.is-large blockquote { font-size: 21px; }
.quote .metric { gap: 24px; }
.quote .metric b { font-size: 24px; }
.m-section .tabs { width: 100%; }
.m-section .tabs .tab { flex: 1; justify-content: center; }
.m-link { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 500; justify-content: center; text-decoration: none; }
.m-link svg { width: 14px; height: 14px; }
.accordion .acc-q { font-size: 16px; }
.m-cta { margin: 64px 12px 0; border-radius: 26px; background: var(--night); color: #fff; padding: 40px 24px 0; overflow: hidden; display: flex; flex-direction: column; gap: 14px; }
.m-cta h2 { color: #fff; font-size: 34px; letter-spacing: -.04em; }
.m-cta p { color: #9aa0ad; font-size: 16px; }
.m-cta .btn { width: 100%; }
.m-cta .art { display: flex; justify-content: center; margin: 4px -40px -150px; }
.m-foot { padding: 48px 20px 40px; display: flex; flex-direction: column; gap: 20px; font-size: 13px; color: var(--muted); }
.m-foot .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; }
.m-foot .cols a { color: var(--ink-2); text-decoration: none; font-size: 14px; padding: 4px 0; }
.m-foot .bottom { border-top: 1px solid var(--line); padding-top: 18px; display: flex; justify-content: space-between; }
`

export function landingMobile(): string {
  const [revenue] = STATS
  const body = `${navbar({ actions: button('', { variant: 'Icon', iconLeft: 'menu', title: 'Menu' }) })}
<header class="m-hero">
  <a class="announce" href="#">${badge('New', 'Signal')}Alerts that explain themselves${icon('arrowRight', 14)}</a>
  <h1>See what moved your numbers, <em>the minute</em> it moves.</h1>
  <p class="lead">Live dashboards, funnels and alerts that tell you why a number changed, not just that it did.</p>
  <div class="ctas">${button('Start free trial', { variant: 'Large', iconRight: 'arrowRight' })}${button('Book a demo', { variant: 'Secondary', size: 'lg', iconLeft: 'play' })}</div>
  <p class="fine">14-day trial · No card required</p>
  <div class="m-shot">
    ${revenue ? statCard({ label: revenue.label, value: revenue.value, delta: revenue.delta, up: revenue.up, note: revenue.note, iconName: revenue.icon, color: 'var(--signal)', spark: revenue.spark }) : ''}
    ${areaChartCard({
      title: 'Revenue by day',
      subtitle: PERIOD,
      chart: {
        width: 280,
        height: 150,
        max: 40_000,
        ticks: 2,
        format: kilo,
        xLabels: [X_LABELS[0], X_LABELS.at(-1)].flatMap((label) => (label ? [label] : [])),
        series: [
          { values: REVENUE, color: '#ff5a1f', fill: true },
          { values: REVENUE_PREVIOUS, color: '#4c5bd4', dashed: true },
        ],
      },
    })}
  </div>
</header>
<section class="m-logos"><p>Trusted by 4,800+ teams</p><div class="grid">${CUSTOMER_LOGOS.slice(0, 6).map(wordmark).join('')}</div></section>
<section class="m-section">
  <span class="eyebrow">Product</span>
  <h2>One place for every metric, and the reason behind it.</h2>
  ${FEATURES.slice(0, 3)
    .map((feature) => featureCard(feature))
    .join('')}
</section>
<section class="m-section">
  <span class="eyebrow">Customers</span>
  ${testimonial(VOICES.large)}
</section>
<section class="m-section">
  <span class="eyebrow">Pricing</span>
  <h2>Simple pricing that grows with you.</h2>
  ${tabs(['Monthly', 'Yearly · save 20%'], 0)}
  ${pricingCard(PLANS[1] as (typeof PLANS)[number])}
  <a class="m-link" href="#">Compare all plans${icon('arrowRight')}</a>
</section>
<section class="m-section">
  <span class="eyebrow">FAQ</span>
  <h2>Questions, answered.</h2>
  ${accordion(FAQ.slice(0, 4))}
</section>
<section class="m-cta">
  <h2>Start seeing why, not just what.</h2>
  <p>Set up in ten minutes and get your first explained alert this week.</p>
  ${button('Start free trial', { variant: 'Large', iconRight: 'arrowRight' })}
  <div class="art">${orbitRings({ size: 420, id: 'mcta' })}</div>
</section>
<footer class="m-foot">
  <a class="logo" href="#" style="color:var(--ink)">${LOGO_SVG}Orbit</a>
  <div class="cols"><a href="#">Product</a><a href="#">Pricing</a><a href="#">Customers</a><a href="#">Docs</a><a href="#">Careers</a><a href="#">Status</a></div>
  <div class="bottom"><span>© 2026 Orbit Analytics, Inc.</span><span>Privacy · Terms</span></div>
</footer>`
  return orbitPage({ title: 'Orbit · Mobile', css: MOBILE_CSS, body })
}

export const LANDING_ARTBOARDS = [
  { id: 'landing', name: 'Landing', width: 1440, html: landing() },
  { id: 'landing-mobile', name: 'Landing · mobile', width: 390, html: landingMobile() },
]
