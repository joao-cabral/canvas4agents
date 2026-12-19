// Orbit, the fictional analytics product of the online demo: its design system (tokens and the
// CSS of its components) and the page wrapper every artboard of the demo uses.

const FONTS =
  'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap'

export const ORBIT_CSS = `
:root {
  --paper: #f6f5f1;
  --surface: #ffffff;
  --sunken: #efede7;
  --ink: #15171c;
  --ink-2: #3d414b;
  --muted: #6b6f7a;
  --line: #e3e1da;
  --line-strong: #cfccc3;
  --night: #0f1218;
  --night-2: #181c25;
  --night-line: #272c38;
  --signal: #ff5a1f;
  --signal-ink: #c2410c;
  --signal-soft: #ffe8dd;
  --teal: #0f9d94;
  --teal-soft: #d8f3ef;
  --indigo: #4c5bd4;
  --indigo-soft: #e3e6fb;
  --amber: #e0a21b;
  --amber-soft: #fbefcf;
  --red: #d63c3c;
  --red-soft: #fbe1e1;
  --green: #1f9d55;
  --green-soft: #dcf3e5;
  --radius-sm: 6px;
  --radius: 10px;
  --radius-lg: 16px;
  --shadow: 0 1px 2px rgba(21, 23, 28, .06), 0 4px 16px rgba(21, 23, 28, .06);
  --shadow-lg: 0 2px 4px rgba(21, 23, 28, .06), 0 16px 48px rgba(21, 23, 28, .14);
  --font: 'Geist', ui-sans-serif, system-ui, sans-serif;
  --mono: 'Geist Mono', ui-monospace, 'SF Mono', monospace;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: var(--font); font-size: 15px; line-height: 1.5; color: var(--ink); background: var(--paper); -webkit-font-smoothing: antialiased; }
h1, h2, h3, h4, p { margin: 0; }
h1 { font-size: 64px; line-height: 1.02; letter-spacing: -.035em; font-weight: 600; }
h2 { font-size: 40px; line-height: 1.08; letter-spacing: -.03em; font-weight: 600; }
h3 { font-size: 20px; line-height: 1.25; letter-spacing: -.015em; font-weight: 600; }
h4 { font-size: 15px; font-weight: 600; }
a { color: inherit; }
img { display: block; max-width: 100%; }
.mono { font-family: var(--mono); font-feature-settings: 'tnum'; }
.muted { color: var(--muted); }
.eyebrow { font-family: var(--mono); font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: var(--signal-ink); }
.lead { font-size: 19px; line-height: 1.55; color: var(--ink-2); }
.container { max-width: 1200px; margin: 0 auto; padding: 0 40px; }
.row { display: flex; align-items: center; gap: 12px; }
.stack { display: flex; flex-direction: column; gap: 12px; }
.dark { background: var(--night); color: #e9eaee; }
.dark .muted, .dark .lead { color: #9aa0ad; }

/* Button */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 16px; border: 1px solid transparent; border-radius: var(--radius-sm); font: 500 14px/1 var(--font); text-decoration: none; cursor: pointer; white-space: nowrap; }
.btn svg { width: 16px; height: 16px; }
.btn-primary { background: var(--ink); color: #fff; }
.btn-signal { background: var(--signal); color: #fff; }
.btn-secondary { background: var(--surface); color: var(--ink); border-color: var(--line-strong); }
.btn-ghost { background: transparent; color: var(--ink-2); }
.btn-danger { background: var(--red); color: #fff; }
.btn-sm { height: 32px; padding: 0 12px; font-size: 13px; }
.btn-lg { height: 48px; padding: 0 22px; font-size: 15px; }
.btn[disabled], .btn.is-disabled { opacity: .45; cursor: not-allowed; }
.dark .btn-secondary { background: transparent; color: #fff; border-color: var(--night-line); }

/* Form fields */
.field { display: flex; flex-direction: column; gap: 6px; }
.label { font-size: 13px; font-weight: 500; color: var(--ink-2); }
.hint { font-size: 12px; color: var(--muted); }
.input { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: var(--radius-sm); font: 400 14px var(--font); color: var(--ink); }
.input .placeholder { color: #9a9ea8; }
.input .placeholder, .input .value { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.input svg { width: 16px; height: 16px; color: var(--muted); }
.input.is-focus { border-color: var(--ink); box-shadow: 0 0 0 3px rgba(21, 23, 28, .1); }
.input.is-error { border-color: var(--red); box-shadow: 0 0 0 3px var(--red-soft); }
.input.is-disabled { background: var(--sunken); color: var(--muted); }
.field .error { font-size: 12px; color: var(--red); }
.toggle { position: relative; width: 36px; height: 20px; border-radius: 999px; background: var(--line-strong); flex: none; }
.toggle::after { content: ''; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .2); }
.toggle.is-on { background: var(--teal); }
.toggle.is-on::after { left: 18px; }
.checkbox { width: 18px; height: 18px; border-radius: 5px; border: 1px solid var(--line-strong); background: var(--surface); display: grid; place-items: center; flex: none; }
.checkbox.is-on { background: var(--ink); border-color: var(--ink); }
.checkbox.is-on::after { content: ''; width: 9px; height: 5px; border: 2px solid #fff; border-top: 0; border-right: 0; transform: translateY(-1px) rotate(-45deg); }

/* Badge */
.badge { display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 999px; font: 500 12px/1 var(--font); background: var(--sunken); color: var(--ink-2); white-space: nowrap; }
.badge::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .8; }
.badge-plain::before { display: none; }
.badge-success { background: var(--green-soft); color: var(--green); }
.badge-warning { background: var(--amber-soft); color: #9a6a00; }
.badge-danger { background: var(--red-soft); color: var(--red); }
.badge-signal { background: var(--signal-soft); color: var(--signal-ink); }
.badge-info { background: var(--indigo-soft); color: var(--indigo); }

/* Avatar */
.avatar { width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; font: 600 12px var(--font); color: #fff; background: var(--indigo); flex: none; overflow: hidden; }
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.avatar-lg { width: 44px; height: 44px; font-size: 15px; }
.avatar-group { display: flex; }
.avatar-group .avatar { border: 2px solid var(--surface); margin-left: -8px; }
.avatar-group .avatar:first-child { margin-left: 0; }

/* Card */
.card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 24px; }
.dark .card { background: var(--night-2); border-color: var(--night-line); }

/* Stat card (a KPI) */
.stat { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 20px; display: flex; flex-direction: column; gap: 6px; }
.stat-label { font-size: 13px; color: var(--muted); display: flex; align-items: center; justify-content: space-between; }
.stat-value { font: 500 30px/1.1 var(--mono); letter-spacing: -.02em; }
.stat-delta { font: 500 12px var(--mono); }
.stat-delta.up { color: var(--green); }
.stat-delta.down { color: var(--red); }
.stat svg.spark { width: 100%; height: 40px; margin-top: 6px; }

/* Tabs */
.tabs { display: flex; gap: 4px; padding: 4px; background: var(--sunken); border-radius: var(--radius); width: max-content; }
.tab { height: 32px; padding: 0 14px; display: grid; place-items: center; border-radius: 7px; font: 500 13px var(--font); color: var(--muted); }
.tab.is-active { background: var(--surface); color: var(--ink); box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }

/* Alert */
.alert { display: flex; gap: 12px; padding: 14px 16px; border-radius: var(--radius); border: 1px solid; font-size: 14px; align-items: flex-start; }
.alert svg { width: 18px; height: 18px; flex: none; margin-top: 1px; }
.alert strong { display: block; margin-bottom: 2px; }
.alert-info { background: var(--indigo-soft); border-color: #c9cef6; color: #2d3891; }
.alert-success { background: var(--green-soft); border-color: #b5e4c8; color: #156c3b; }
.alert-warning { background: var(--amber-soft); border-color: #f0da9e; color: #7a5500; }
.alert-danger { background: var(--red-soft); border-color: #f3c0c0; color: #9b2424; }

/* Navbar (marketing site) */
.navbar { display: flex; align-items: center; gap: 32px; height: 72px; padding: 0 40px; }
.navbar .links { display: flex; gap: 28px; font-size: 14px; color: var(--ink-2); }
.navbar .links a { text-decoration: none; }
.navbar .spacer { flex: 1; }
.logo { display: inline-flex; align-items: center; gap: 10px; font: 600 18px var(--font); letter-spacing: -.02em; text-decoration: none; }
.logo svg { width: 26px; height: 26px; }
.dark .navbar .links { color: #b9bdc7; }

/* Sidebar (app) */
.sidebar { width: 240px; background: var(--night); color: #c5c9d3; padding: 20px 12px; display: flex; flex-direction: column; gap: 4px; }
.sidebar .logo { color: #fff; padding: 4px 10px 20px; }
.nav-item { display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 10px; border-radius: 7px; font-size: 14px; color: #a7acb8; text-decoration: none; }
.nav-item svg { width: 17px; height: 17px; }
.nav-item.is-active { background: var(--night-2); color: #fff; }
.nav-item .count { margin-left: auto; font: 500 11px var(--mono); color: #7b8190; }
.nav-section { font: 500 11px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: #5f6574; padding: 18px 10px 6px; }

/* Table */
.table { width: 100%; border-collapse: collapse; font-size: 14px; }
.table th { text-align: left; font: 500 12px var(--font); color: var(--muted); padding: 10px 16px; border-bottom: 1px solid var(--line); background: #fbfaf7; }
.table td { padding: 12px 16px; border-bottom: 1px solid var(--line); }
.table td.num, .table th.num { text-align: right; font-family: var(--mono); }

/* Pricing card */
.pricing { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 28px; display: flex; flex-direction: column; gap: 20px; }
.pricing .price { font: 500 44px/1 var(--mono); letter-spacing: -.03em; }
.pricing .price small { font: 400 14px var(--font); color: var(--muted); letter-spacing: 0; }
.pricing ul { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 10px; font-size: 14px; color: var(--ink-2); }
.pricing li { display: flex; gap: 10px; }
.pricing li::before { content: ''; flex: none; width: 16px; height: 16px; margin-top: 2px; border-radius: 50%; background: var(--teal-soft) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4.5 8.2l2.2 2.2 4.8-4.8' fill='none' stroke='%230f9d94' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/16px no-repeat; }
.pricing.is-featured { background: var(--night); color: #fff; border-color: var(--night); box-shadow: var(--shadow-lg); }
.pricing.is-featured ul { color: #c5c9d3; }
.pricing.is-featured .muted { color: #9aa0ad; }

/* Testimonial */
.quote { margin: 0; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 28px; display: flex; flex-direction: column; gap: 20px; }
.quote blockquote { margin: 0; font-size: 18px; line-height: 1.5; letter-spacing: -.01em; }
.quote figcaption { display: flex; align-items: center; gap: 12px; font-size: 14px; }

/* Feature */
.feature { display: flex; flex-direction: column; gap: 10px; }
.feature .icon { width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center; background: var(--signal-soft); color: var(--signal-ink); }
.feature .icon svg { width: 20px; height: 20px; }

/* Toast */
.toast { display: flex; align-items: center; gap: 12px; padding: 12px 14px; background: var(--night); color: #fff; border-radius: var(--radius); box-shadow: var(--shadow-lg); font-size: 14px; width: max-content; }
.toast .action { color: var(--signal); font-weight: 500; margin-left: auto; padding-left: 12px; }

/* Empty state */
.empty { border: 1px dashed var(--line-strong); border-radius: var(--radius-lg); padding: 40px; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }

/* Chart */
.chart { width: 100%; height: auto; display: block; overflow: visible; }
.legend { display: flex; gap: 16px; font-size: 12px; color: var(--muted); }
.legend span { display: inline-flex; align-items: center; gap: 6px; }
.legend i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }
.legend i.dash { width: 14px; height: 0; border-radius: 0; border-top: 2px dashed currentColor; }

/* ——— Additions ——— */
.num { font-family: var(--mono); font-feature-settings: 'tnum'; letter-spacing: -.01em; }
.kbd { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 5px; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 5px; font: 500 11px var(--mono); color: var(--muted); background: var(--surface); }
.btn-icon { width: 36px; height: 36px; padding: 0; }
.btn-icon.btn-sm { width: 32px; height: 32px; }
.btn-signal:hover { background: #f04f15; }
.dark .btn-ghost { color: #c5c9d3; }
.input.is-search { height: 36px; background: var(--surface); }
.input .value { color: var(--ink); }
.input .kbd { margin-left: auto; }
.field .hint svg { width: 13px; height: 13px; vertical-align: -2px; }
.check-row { display: inline-flex; align-items: center; gap: 10px; font-size: 14px; color: var(--ink-2); }

/* Avatar colors */
.avatar.av-teal { background: var(--teal); }
.avatar.av-indigo { background: var(--indigo); }
.avatar.av-amber { background: #c98a0b; }
.avatar.av-signal { background: var(--signal); }
.avatar.av-ink { background: var(--ink-2); }
.avatar.av-green { background: var(--green); }
.avatar.av-rose { background: #c2416b; }
.avatar-sm { width: 24px; height: 24px; font-size: 10px; }
.avatar-group .avatar.more { background: var(--sunken); color: var(--ink-2); font: 500 11px var(--mono); }

/* Stat card */
.stat-label .stat-icon { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; background: var(--sunken); color: var(--ink-2); }
.stat-label .stat-icon svg { width: 15px; height: 15px; }
.stat-foot { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
.stat-delta { display: inline-flex; align-items: center; gap: 2px; height: 20px; padding: 0 6px; border-radius: 5px; }
.stat-delta svg { width: 12px; height: 12px; }
.stat-delta.up { background: var(--green-soft); }
.stat-delta.down { background: var(--red-soft); }
.stat svg.spark { display: block; height: 44px; margin-top: 8px; }
.dark .stat { background: var(--night-2); border-color: var(--night-line); }

/* Tabs: underline */
.tab { display: inline-flex; align-items: center; gap: 6px; }
.tab .count { font: 500 11px var(--mono); color: #9a9ea8; }
.tabs.tabs-line { background: none; padding: 0; gap: 24px; border-radius: 0; border-bottom: 1px solid var(--line); width: auto; }
.tabs-line .tab { height: 42px; padding: 0; border-radius: 0; margin-bottom: -1px; border-bottom: 2px solid transparent; font-size: 14px; }
.tabs-line .tab.is-active { background: none; box-shadow: none; border-bottom-color: var(--ink); }
.dark .tabs { background: var(--night-2); }
.dark .tab.is-active { background: #262b37; color: #fff; }

/* Alert */
.alert .alert-body { flex: 1; line-height: 1.45; }
.alert .alert-body span { opacity: .85; }
.alert .alert-action { margin-left: auto; font-weight: 500; white-space: nowrap; text-decoration: underline; text-underline-offset: 3px; }
.alert .alert-time { margin-left: auto; font: 500 11px var(--mono); opacity: .7; white-space: nowrap; }

/* Navbar */
.navbar .links a.is-active { color: var(--ink); font-weight: 500; }
.navbar .actions { display: flex; align-items: center; gap: 8px; }
.navbar.is-dark { color: #fff; }
.navbar.is-dark .links { color: #b9bdc7; }
.navbar.is-dark .links a.is-active { color: #fff; }
.navbar.is-dark .btn-ghost { color: #d5d8df; }

/* Sidebar */
.sidebar .workspace { display: flex; align-items: center; gap: 10px; margin: 0 2px 14px; padding: 8px; border: 1px solid var(--night-line); border-radius: 10px; color: #fff; font-size: 13px; font-weight: 500; }
.sidebar .workspace small { display: block; font: 400 11px var(--font); color: #7b8190; }
.sidebar .workspace .ws-mark { width: 28px; height: 28px; border-radius: 7px; display: grid; place-items: center; background: #2b3242; color: #ffd4c2; font: 600 12px var(--font); }
.sidebar .workspace svg { margin-left: auto; width: 14px; height: 14px; color: #7b8190; }
.nav-item .count.is-new { background: var(--signal); color: #fff; padding: 1px 6px; border-radius: 999px; }
.sidebar .sidebar-foot { margin-top: auto; padding: 12px 8px 0; border-top: 1px solid var(--night-line); display: flex; align-items: center; gap: 10px; font-size: 13px; color: #fff; }
.sidebar .sidebar-foot small { display: block; color: #7b8190; font-size: 11px; }
.sidebar .sidebar-foot svg { margin-left: auto; width: 16px; height: 16px; color: #7b8190; }
.sidebar .usage { margin: 12px 2px; padding: 12px; border-radius: 10px; background: var(--night-2); font-size: 12px; color: #a7acb8; }
.sidebar .usage strong { color: #fff; font-weight: 500; }
.sidebar .usage .track { height: 4px; border-radius: 4px; background: #2b3140; margin: 10px 0 6px; overflow: hidden; }
.sidebar .usage .track i { display: block; height: 100%; border-radius: 4px; background: var(--signal); }

/* Table */
.table-card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); overflow: hidden; }
.table-card .table-top { display: flex; align-items: center; gap: 12px; padding: 16px 20px; border-bottom: 1px solid var(--line); }
.table-card .table-top h3 { font-size: 16px; }
.table-card .table-top .spacer { flex: 1; }
.table-card .table tbody tr:last-child td { border-bottom: 0; }
.table-card .table-foot { display: flex; align-items: center; gap: 12px; padding: 12px 20px; border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); }
.table-card .table-foot .pager { margin-left: auto; display: flex; gap: 4px; }
.table-card .pager span { min-width: 32px; height: 32px; display: grid; place-items: center; border: 1px solid var(--line); border-radius: 7px; font: 500 12px var(--mono); color: var(--ink-2); background: var(--surface); }
.table-card .pager span.is-active { background: var(--ink); border-color: var(--ink); color: #fff; }
.table-card .pager span svg { width: 14px; height: 14px; }
.table td { color: var(--ink-2); vertical-align: middle; }
.table th.num { font-family: var(--font); }
.table td.strong { color: var(--ink); font-weight: 500; }
.table th:first-child, .table td:first-child { padding-left: 20px; }
.table th:last-child, .table td:last-child { padding-right: 20px; }
.table .cell { display: flex; align-items: center; gap: 12px; }
.table .cell small { display: block; color: var(--muted); font-size: 12px; }
.table .cell .src { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; background: var(--sunken); color: var(--ink-2); flex: none; }
.table .cell .src svg { width: 15px; height: 15px; }
.table svg.spark { width: 96px; height: 28px; display: block; margin-left: auto; }
.table tr.is-selected td { background: #fff8f4; }

/* Pricing */
.pricing .plan { display: flex; align-items: center; justify-content: space-between; }
.pricing .plan h3 { font-size: 18px; }
.pricing .desc { font-size: 14px; color: var(--muted); min-height: 42px; }
.pricing .btn { width: 100%; }
.pricing .rule { height: 1px; background: var(--line); }
.pricing.is-featured .rule { background: var(--night-line); }
.pricing.is-featured .badge-signal { background: var(--signal); color: #fff; }
.pricing.is-featured .badge-signal::before { background: #fff; }
.pricing.is-featured li::before { background-color: rgba(15, 157, 148, .22); }

/* Testimonial */
.quote .stars { display: flex; gap: 2px; color: var(--signal); }
.quote .stars svg { width: 15px; height: 15px; fill: currentColor; }
.quote figcaption small { display: block; color: var(--muted); font-size: 13px; }
.quote.is-large { background: var(--night); color: #fff; border-color: var(--night); padding: 40px; justify-content: space-between; }
.quote.is-large blockquote { font-size: 28px; line-height: 1.32; letter-spacing: -.02em; }
.quote.is-large figcaption small { color: #9aa0ad; }
.quote .metric { display: flex; gap: 32px; padding-top: 20px; border-top: 1px solid var(--night-line); }
.quote .metric b { display: block; font: 500 28px var(--mono); letter-spacing: -.03em; color: #fff; }
.quote .metric span { font-size: 13px; color: #9aa0ad; }

/* Feature */
.feature.is-boxed { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 28px; gap: 12px; }
.feature .icon.teal { background: var(--teal-soft); color: var(--teal); }
.feature .icon.indigo { background: var(--indigo-soft); color: var(--indigo); }
.feature .icon.amber { background: var(--amber-soft); color: #9a6a00; }
.feature p { color: var(--muted); font-size: 15px; }
.feature .more { margin-top: auto; padding-top: 8px; display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 500; color: var(--ink); text-decoration: none; }
.feature .more svg { width: 14px; height: 14px; }

/* Toast */
.toast svg { width: 18px; height: 18px; flex: none; }
.toast .ok { color: #4fd1c5; }
.toast small { display: block; color: #9aa0ad; font-size: 12px; }

/* Empty state */
.empty .empty-icon { width: 48px; height: 48px; border-radius: 14px; display: grid; place-items: center; background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow); color: var(--ink-2); }
.empty .empty-icon svg { width: 22px; height: 22px; }
.empty p { color: var(--muted); max-width: 34ch; font-size: 14px; }

/* Chart panel */
.chart-card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 20px; display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.chart-card .chart-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.chart-card .chart-head h3 { font-size: 15px; font-weight: 600; letter-spacing: -.01em; }
.chart-card .chart-head p { font-size: 13px; color: var(--muted); }
.chart-card .chart-value { display: flex; align-items: baseline; gap: 10px; margin-top: 6px; }
.chart-card .chart-value b { font: 500 28px/1.1 var(--mono); letter-spacing: -.03em; }
.chart-card .chart-value .stat-delta { font: 500 12px var(--mono); }
.chart-card .chart-value .stat-delta.up { color: var(--green); }
.chart-card .chart-value .stat-delta.down { color: var(--red); }
.chart .axis { font: 400 11px var(--mono); fill: #8b8f99; }
.chart .axis.strong { fill: var(--ink); font-weight: 500; }
.chart .tip-title { font: 600 12px var(--font); fill: #fff; }
.chart .tip-label { font: 400 12px var(--font); fill: #b9bdc7; }
.chart .tip-value { font: 500 12px var(--mono); fill: #fff; }
.chart.donut { width: auto; flex: none; }
.chart .donut-value { font: 500 22px var(--mono); fill: var(--ink); letter-spacing: -.02em; }
.chart-card .funnel-steps { display: grid; gap: 0; }
.chart-card .funnel-steps > div { padding-right: 20px; white-space: nowrap; }
.chart-card .funnel-steps div { font-size: 12px; color: var(--muted); }
.chart-card .funnel-steps b { display: block; font: 500 18px var(--mono); color: var(--ink); letter-spacing: -.02em; margin-top: 2px; }
.chart-card .funnel-steps em { font-style: normal; font: 500 11px var(--mono); color: var(--signal-ink); }
.chart-card .donut-row { display: flex; align-items: center; gap: 28px; }
.chart-card .donut-row.is-stacked { flex-direction: column; align-items: stretch; gap: 20px; }
.chart-card .donut-row.is-stacked svg { margin: 4px auto 0; }
.chart-card .donut-list { flex: 1; display: flex; flex-direction: column; gap: 10px; font-size: 13px; }
.chart-card .donut-list div { display: flex; align-items: center; gap: 8px; color: var(--ink-2); }
.chart-card .donut-list i { width: 8px; height: 8px; border-radius: 2px; }
.chart-card .donut-list b { margin-left: auto; font: 500 13px var(--mono); color: var(--ink); }
.chart-card .cohort { display: grid; grid-template-columns: 84px repeat(7, 1fr); gap: 3px; font: 500 11px var(--mono); }
.chart-card .cohort span { height: 30px; display: grid; place-items: center; border-radius: 5px; color: var(--ink); }
.chart-card .cohort .h { color: var(--muted); height: 22px; font-weight: 400; }
.chart-card .cohort .c { justify-items: start; padding-left: 2px; color: var(--ink-2); font-family: var(--font); font-weight: 400; font-size: 12px; }
.chart-card .cohort .x { background: transparent; }
.dark .chart-card { background: var(--night-2); border-color: var(--night-line); }
.dark .chart-card .chart-head p { color: #9aa0ad; }

/* Accordion */
.accordion { border-top: 1px solid var(--line); }
.accordion .acc-item { border-bottom: 1px solid var(--line); padding: 22px 0; }
.accordion .acc-q { display: flex; align-items: center; justify-content: space-between; gap: 24px; font-size: 17px; font-weight: 500; letter-spacing: -.01em; }
.accordion .acc-q svg { width: 18px; height: 18px; flex: none; color: var(--muted); }
.accordion .acc-a { margin-top: 10px; color: var(--ink-2); font-size: 15px; max-width: 62ch; }

/* Tab bar (mobile app) */
.tabbar { display: flex; justify-content: space-around; padding: 8px 12px 28px; background: rgba(255, 255, 255, .94); border-top: 1px solid var(--line); }
.tabbar .tabbar-item { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; width: 64px; padding-top: 6px; font: 500 10.5px var(--font); color: #8b8f99; text-decoration: none; }
.tabbar .tabbar-item svg { width: 22px; height: 22px; }
.tabbar .tabbar-item.is-active { color: var(--ink); }
.tabbar .tabbar-item .dot { position: absolute; top: 3px; left: 38px; width: 8px; height: 8px; border-radius: 50%; background: var(--signal); border: 2px solid #fff; }
`

/** The Orbit mark: a dot in orbit around a ring. */
export const LOGO_SVG = `<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><circle cx="16" cy="16" r="11" stroke="currentColor" stroke-width="2.5"/><circle cx="25" cy="9" r="4.5" fill="#ff5a1f"/></svg>`

/** A whole page with Orbit's fonts and CSS; `css` adds the page's own rules. */
export function orbitPage({
  title,
  body,
  css = '',
  bodyClass,
}: {
  title: string
  body: string
  css?: string
  bodyClass?: string
}): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="${FONTS}">
<style>${ORBIT_CSS}${css}</style>
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
${body}
</body>
</html>
`
}
