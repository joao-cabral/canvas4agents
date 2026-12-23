// The "Responsive" file: one screen that changes shape with its width, for the Preview's ruler and
// side by side. Each breakpoint is where the content stops fitting, not a device.
import { icon } from '../icons.js'
import { LOGO_SVG, orbitPage } from '../orbit.js'

const NAV = [
  { label: 'Overview', icon: 'overview' },
  { label: 'Invoices', icon: 'file' },
  { label: 'Customers', icon: 'users' },
  { label: 'Reports', icon: 'chart' },
  { label: 'Settings', icon: 'settings' },
] as const

const INVOICES = [
  ['Brightline', 'INV-2041 · Due Dec 28', 'Priya Raman', 'Overdue', '$12,400.00'],
  ['Halcyon Health', 'INV-2040 · Due Jan 4', 'Tomás Ferreira', 'Open', '$8,250.00'],
  ['Northwind', 'INV-2039 · Due Dec 19', 'Hannah Weiss', 'Paid', '$4,980.00'],
  ['Fieldnote', 'INV-2038 · Due Dec 16', 'Kenji Watanabe', 'Paid', '$21,600.00'],
  ['Copperleaf', 'INV-2037 · Due Jan 9', 'Amara Osei', 'Open', '$3,120.00'],
  ['Juniper & Co.', 'INV-2036 · Due Jan 12', 'Priya Raman', 'Draft', '$6,400.00'],
] as const

// Table: 176 + 140 + 88 + 104, three gaps of 16 and 16 of padding = 572. With the 64 px rail and
// 2 × 20 of page padding, the rows become cards under 676 px (42.25em). The 216 px sidebar would
// break the table at 828, so it becomes a rail first, with some headroom, at 848 px (53em).
const CSS = `
body { min-height: 100vh; min-height: 100dvh; background: var(--surface); }
.shell { display: grid; grid-template-columns: 216px minmax(0, 1fr); min-height: 100vh; min-height: 100dvh; }
.side { display: flex; flex-direction: column; gap: 4px; padding: 20px 12px; background: var(--paper); border-right: 1px solid var(--line); }
.brand { display: flex; align-items: center; gap: 10px; height: 32px; margin: 0 0 16px; padding: 0 10px; font-weight: 600; }
.brand svg { width: 22px; height: 22px; flex: none; }
.link { display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 11px; border-radius: 8px; color: var(--muted); font-size: 14px; text-decoration: none; }
.link svg { width: 18px; height: 18px; flex: none; }
.link.on { background: var(--sunken); color: var(--ink); font-weight: 500; }
.page { min-width: 0; padding: 24px 20px; }
.head { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
.head h1 { flex: 1; font-size: clamp(1.375rem, 1.228rem + .652vw, 1.75rem); line-height: 1.2; letter-spacing: -.025em; }
.new { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px; border: 0; border-radius: 8px; background: var(--ink); color: #fff; font: 500 14px var(--font); }
.new svg { width: 16px; height: 16px; }
.cols, .inv { display: grid; grid-template-columns: minmax(176px, 1fr) 140px 88px 104px; gap: 16px; align-items: center; padding: 0 8px; }
.cols { height: 36px; font-size: 13px; color: var(--muted); }
.inv { min-height: 60px; border-top: 1px solid var(--line); font-size: 14px; }
.who b { display: block; font-weight: 500; }
.who small { color: var(--muted); font-size: 13px; }
.amount { text-align: right; font-weight: 500; font-variant-numeric: tabular-nums; }
.status { justify-self: start; padding: 2px 9px; border-radius: 6px; font-size: 13px; background: var(--sunken); color: var(--ink-2); }
.status.Overdue { background: var(--red-soft); color: #a32020; }
.status.Open { background: var(--indigo-soft); color: #3543ad; }
.status.Paid { background: var(--green-soft); color: #126b38; }

@media (width < 53em) {
  .shell { grid-template-columns: 64px minmax(0, 1fr); }
  .link span, .brand span { display: none; }
}
@media (width < 42.25em) {
  .cols { display: none; }
  .list { display: grid; gap: 10px; }
  .inv { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "who amount" "contact status"; gap: 12px; padding: 14px; border: 1px solid var(--line); border-radius: 12px; }
  .who { grid-area: who; }
  .contact { grid-area: contact; }
  .status { grid-area: status; justify-self: end; }
  .amount { grid-area: amount; align-self: start; }
}
@media (width < 30em) {
  .shell { display: block; padding-bottom: calc(57px + env(safe-area-inset-bottom)); }
  .side { position: fixed; inset: auto 0 0; z-index: 1; flex-direction: row; justify-content: space-around; gap: 0; padding: 4px 4px calc(4px + env(safe-area-inset-bottom)); border: 0; border-top: 1px solid var(--line); }
  .brand { display: none; }
  .link { flex: 1; flex-direction: column; justify-content: center; gap: 3px; height: 48px; padding: 0; font-size: 11px; }
  .link.on { background: none; }
  .link span { display: block; }
  .page { padding: 20px 16px; }
  .new { width: 44px; height: 44px; justify-content: center; padding: 0; border-radius: 50%; }
  .new span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
}
`

export function responsiveInvoices(): string {
  const nav = NAV.map(
    (item) =>
      `<a class="link${item.label === 'Invoices' ? ' on' : ''}" href="#" aria-label="${item.label}">${icon(item.icon)}<span>${item.label}</span></a>`,
  ).join('')
  const rows = INVOICES.map(
    ([customer, detail, contact, status, amount]) =>
      `<article class="inv"><div class="who"><b>${customer}</b><small>${detail}</small></div><div class="contact">${contact}</div><span class="status ${status}">${status}</span><div class="amount">${amount}</div></article>`,
  ).join('')
  return orbitPage({
    title: 'Orbit · Invoices',
    css: CSS,
    body: `<div class="shell">
<nav class="side"><div class="brand">${LOGO_SVG}<span>Orbit</span></div>${nav}</nav>
<main class="page">
<header class="head"><h1>Invoices</h1><button class="new" type="button">${icon('plus')}<span>New invoice</span></button></header>
<div class="cols"><span>Customer</span><span>Contact</span><span>Status</span><span class="amount">Amount</span></div>
<section class="list">${rows}</section>
</main>
</div>`,
  })
}

export const RESPONSIVE_ARTBOARDS = [
  { id: 'invoices', name: 'Invoices', width: 1280, html: responsiveInvoices() },
]
