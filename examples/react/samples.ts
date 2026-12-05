import type { CanvasArtboard } from 'canvas4agents/react'

const photo = (seed: string, width = 960, height = 640) =>
  `https://picsum.photos/seed/${seed}/${width}/${height}`

const coffee = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Morning Roast</title>
<style>
  :root { --brand: #7c2d12; --accent: #f59e0b; --ink: #1c1917; --paper: #fffbeb; --radius: 14px; }
  body { margin: 0; font-family: Georgia, serif; color: var(--ink); background: var(--paper); }
  nav { display: flex; justify-content: space-between; align-items: center; padding: 20px 48px; }
  nav strong { font-size: 20px; color: var(--brand); }
  nav a { color: var(--ink); margin-left: 24px; text-decoration: none; font-family: system-ui, sans-serif; font-size: 14px; }
  .hero { display: flex; gap: 48px; align-items: center; padding: 48px; }
  .hero h1 { font-size: 56px; line-height: 1.05; margin: 0 0 16px; }
  .hero p { font-size: 18px; max-width: 460px; margin: 0 0 28px; }
  .hero img { width: 520px; height: 380px; object-fit: cover; border-radius: var(--radius); }
  .button { display: inline-block; padding: 14px 28px; border-radius: 999px; background: var(--brand); color: #fff; text-decoration: none; font-family: system-ui, sans-serif; font-weight: 600; }
  .menu { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; padding: 48px; }
  .item { background: #fff; border-radius: var(--radius); overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,.08); }
  .item img { width: 100%; height: 180px; object-fit: cover; display: block; }
  .item h3 { margin: 16px 16px 4px; }
  .item p { margin: 0 16px 16px; font-family: system-ui, sans-serif; font-size: 14px; color: #57534e; }
  footer { padding: 32px 48px; font-family: system-ui, sans-serif; font-size: 13px; color: #78716c; }
  @media (max-width: 767px) {
    nav { padding: 16px 20px; }
    .hero { flex-direction: column; align-items: stretch; gap: 24px; padding: 24px 20px; }
    .hero h1 { font-size: 40px; }
    .hero img { width: 100%; height: 240px; }
    .menu { grid-template-columns: 1fr; padding: 24px 20px; }
    footer { padding: 24px 20px; }
  }
</style>
</head>
<body>
  <nav><strong>Morning Roast</strong><div><a href="#menu">Menu</a><a href="#visit">Visit</a></div></nav>
  <section class="hero" data-c4a-section="hero">
    <div>
      <h1>Small batch coffee, roasted at dawn</h1>
      <p>Single-origin beans from farms we visit every year. Freshly roasted, shipped the same week.</p>
      <a class="button" href="#menu" data-c4a-cta="menu">See the menu</a>
    </div>
    <img src="${photo('roast')}" alt="Coffee beans">
  </section>
  <section class="menu" id="menu" data-c4a-section="menu">
    <div class="item"><img src="${photo('espresso', 600, 400)}" alt="Espresso"><h3>Espresso</h3><p>Dark chocolate, cherry, a long finish.</p></div>
    <div class="item"><img src="${photo('latte', 600, 400)}" alt="Latte"><h3>Oat latte</h3><p>Silky, nutty and not too sweet.</p></div>
    <div class="item"><img src="${photo('pourover', 600, 400)}" alt="Pour over"><h3>Pour over</h3><p>Bright, floral, brewed by hand.</p></div>
  </section>
  <footer id="visit">Open daily 7am – 4pm · 12 Harbor Street</footer>
</body>
</html>`

const app = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Planwise</title>
<style>
  :root { --brand: #4f46e5; --brand-soft: #eef2ff; --ink: #0f172a; --muted: #64748b; --gap: 24px; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, sans-serif; color: var(--ink); }
  header { text-align: center; padding: 96px 24px 64px; background: linear-gradient(180deg, var(--brand-soft), #ffffff); }
  header h1 { font-size: 52px; margin: 0 auto 16px; max-width: 760px; letter-spacing: -0.02em; }
  header p { font-size: 19px; color: var(--muted); margin: 0 auto 32px; max-width: 560px; }
  .cta { display: inline-flex; gap: 12px; }
  .primary { padding: 14px 24px; border-radius: 10px; background: var(--brand); color: #fff; text-decoration: none; font-weight: 600; }
  .secondary { padding: 14px 24px; border-radius: 10px; border: 1px solid #cbd5e1; color: var(--ink); text-decoration: none; font-weight: 600; }
  .shot { display: block; width: min(960px, 90%); margin: 48px auto 0; border-radius: 16px; box-shadow: 0 24px 64px rgba(15,23,42,.18); }
  .features { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--gap); max-width: 1080px; margin: 0 auto; padding: 80px 24px; }
  .feature h3 { margin: 12px 0 8px; font-size: 18px; }
  .feature p { margin: 0; color: var(--muted); line-height: 1.6; }
  .dot { width: 40px; height: 40px; border-radius: 10px; background: var(--brand-soft); }
  .pricing { text-align: center; padding: 64px 24px 96px; background: #f8fafc; }
  .pricing h2 { font-size: 36px; margin: 0 0 12px; }
  @media (max-width: 767px) {
    header { padding: 64px 20px 48px; }
    header h1 { font-size: 36px; }
    .features { grid-template-columns: 1fr; padding: 48px 20px; }
  }
</style>
</head>
<body>
  <header>
    <h1>Plan the week in five minutes</h1>
    <p>Planwise turns your tasks, meetings and goals into one calm schedule.</p>
    <div class="cta"><a class="primary" href="#pricing">Start free</a><a class="secondary" href="#features">How it works</a></div>
    <img class="shot" src="${photo('dashboard', 1200, 700)}" alt="Product screenshot">
  </header>
  <section class="features" id="features">
    <div class="feature"><div class="dot"></div><h3>Smart blocks</h3><p>Tasks find their own slot between meetings.</p></div>
    <div class="feature"><div class="dot"></div><h3>Weekly review</h3><p>Every Friday, see what moved and what did not.</p></div>
    <div class="feature"><div class="dot"></div><h3>Shared calendars</h3><p>Invite your team and plan the sprint together.</p></div>
  </section>
  <section class="pricing" id="pricing">
    <h2>Free for your first project</h2>
    <p>Upgrade when your team grows.</p>
  </section>
</body>
</html>`

const studio = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>North Studio</title>
<style>
  :root { --bg: #0b0b0c; --fg: #f5f5f4; --accent: #a3e635; }
  body { margin: 0; background: var(--bg); color: var(--fg); font-family: "Helvetica Neue", Arial, sans-serif; }
  .intro { padding: 120px 64px 64px; }
  .intro h1 { font-size: 88px; line-height: .95; margin: 0; letter-spacing: -0.04em; }
  .intro h1 em { color: var(--accent); font-style: normal; }
  .intro p { margin: 32px 0 0; font-size: 18px; max-width: 520px; color: #a8a29e; }
  .work { display: grid; grid-template-columns: 2fr 1fr; gap: 16px; padding: 0 64px 64px; }
  .work img { width: 100%; height: 100%; min-height: 260px; object-fit: cover; display: block; border-radius: 4px; }
  .contact { padding: 64px; border-top: 1px solid #292524; display: flex; justify-content: space-between; align-items: center; }
  .contact a { color: var(--bg); background: var(--accent); padding: 16px 32px; border-radius: 999px; text-decoration: none; font-weight: 700; }
  @media (max-width: 767px) {
    .intro { padding: 72px 20px 40px; }
    .intro h1 { font-size: 48px; }
    .work { grid-template-columns: 1fr; padding: 0 20px 40px; }
    .contact { flex-direction: column; align-items: flex-start; gap: 16px; padding: 40px 20px; }
  }
</style>
</head>
<body>
  <section class="intro">
    <h1>We design <em>brands</em> that people remember.</h1>
    <p>An independent studio for identity, web and motion. Based in Lisbon, working everywhere.</p>
  </section>
  <section class="work">
    <img src="${photo('studio-a', 1000, 700)}" alt="Project one">
    <img src="${photo('studio-b', 600, 700)}" alt="Project two">
  </section>
  <section class="contact">
    <h2>Have a project?</h2>
    <a href="#">Say hello</a>
  </section>
</body>
</html>`

const event = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Field Notes Conference</title>
<style>
  :root { --brand: #0f766e; --sun: #fde68a; --ink: #134e4a; }
  body { margin: 0; font-family: Verdana, sans-serif; color: var(--ink); background: #f0fdfa; }
  .banner { position: relative; height: 420px; background: url("${photo('mountains', 1400, 600)}") center / cover; display: flex; align-items: flex-end; }
  .banner div { background: rgba(255,255,255,.92); margin: 32px; padding: 28px 32px; border-radius: 12px; max-width: 520px; }
  .banner h1 { margin: 0 0 8px; font-size: 40px; }
  .banner p { margin: 0; }
  .schedule { padding: 56px 32px; max-width: 880px; margin: 0 auto; }
  .row { display: flex; gap: 24px; padding: 16px 0; border-bottom: 1px solid #99f6e4; }
  .row b { width: 90px; flex-shrink: 0; }
  .seats { text-align: center; padding: 56px 24px 80px; background: var(--sun); }
  .seats a { display: inline-block; margin-top: 16px; padding: 14px 32px; background: var(--brand); color: #fff; border-radius: 8px; text-decoration: none; }
</style>
</head>
<body>
  <section class="banner"><div><h1>Field Notes 2027</h1><p>Two days of talks on travel writing and photography.</p></div></section>
  <section class="schedule">
    <h2>Schedule</h2>
    <div class="row"><b>09:00</b><span>Opening: why we keep notebooks</span></div>
    <div class="row"><b>10:30</b><span>Light, weather and the patient photographer</span></div>
    <div class="row"><b>14:00</b><span>Workshop: one page a day</span></div>
  </section>
  <section class="seats"><h2>Seats are limited</h2><a href="#">Save your seat</a></section>
</body>
</html>`

export const SAMPLE_ARTBOARDS: CanvasArtboard[] = [
  { id: 'coffee', name: 'Coffee shop', html: coffee },
  { id: 'app', name: 'App launch', html: app },
  { id: 'studio', name: 'Design studio', html: studio },
  { id: 'event', name: 'Conference', html: event },
]
