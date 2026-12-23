---

name: canvas4agents
colors:
night: '#0a0a0c'
canvas: '#111113'
surface: '#18181b'
raised: '#202023'
line: '#27272a'
line-strong: '#3f3f46'
fg: '#f4f4f5'
fg-muted: '#a1a1aa'
fg-subtle: '#71717a'
you: '#3b82f6'
agent: '#c6f135'
agent-ink: '#1a2200'
guide: '#f43f5e'
ok: '#22c55e'
typography:
sans: Geist
mono: Geist Mono
display: 72px / 1.0 / -0.04em / 600
h2: 44px / 1.05 / -0.03em / 600
h3: 20px / 1.3 / -0.015em / 600
body: 16px / 1.6
small: 13px / 1.5
label: 12px mono, uppercase, 0.08em
radius:
sm: 6px
md: 10px
lg: 16px
spacing: 4px base (4, 8, 12, 16, 24, 32, 48, 64, 96, 128)
---

# canvas4agents

The brand of the project's own surfaces: the site (`canvas4agents.dev`), the README images and
the posts. The Studio and the canvas keep their own theme (`canvas4agents/react/styles.css`); this
brand is built to sit next to them: the same near-black canvas, the same blue selection.

## Idea

A canvas where two people work: **you** and **the agent**. Every visual decision follows from that.

- **You are blue** (`you`, the selection blue of the editor).
- **The agent is lime** (`agent`), the only loud color, and it only appears where the agent acts:
  its cursor, its strokes, its highlights, the primary call to action.
- Everything else is grayscale on a near-black canvas with a dot grid, like the Studio.

## Colors

- Backgrounds go from `night` (page) to `canvas` (sections, the dot-grid areas) to `surface` and
  `raised` (cards, code, panels). Borders are `line`, hover borders `line-strong`.
- Text is `fg`; secondary text `fg-muted`; captions and labels `fg-subtle`. Never put text below
  `fg-subtle` on `night`.
- `agent` on dark backgrounds carries `agent-ink` text when filled (buttons, labels).
- `guide` (pink-red) is only for measurement guides and spacing marks in illustrations.
- `ok` (green) is only for a confirmation that just happened, such as a copied code block, and
  fades back after a moment.

## Typography

- Geist for everything, Geist Mono for code, numbers, labels and the cursors' name tags.
- Display headlines are large, tight and short (one idea, at most two lines).
- Labels above sections are mono, uppercase, `fg-subtle`, with a small lime or blue square.

## Components

- **Cursor**: the arrow pointer plus a name tag (filled pill in its color, mono 12px). `You` is
  blue, the agent is lime with dark text. Cursors move on eased curves, never linearly.
- **Button**: 44px high, radius `sm`. Primary is lime with `agent-ink` text; secondary is a
  transparent button with a `line-strong` border.
- **Code line**: `surface`, mono 14px, a `$` in `fg-subtle`, a copy button on the right.
- **Card**: `surface` with a `line` border, radius `lg`, 24 to 32px padding.
- **Artboard**: a white or dark page with a small name above it in `fg-subtle`, like the canvas.

## Motion

- Motion shows the product working: cursors move, draw and edit. Nothing moves only to decorate.
- Eased (cubic-bezier(.2, .8, .2, 1)), 300 to 900ms per gesture, with pauses that let a reader
  follow.
- `prefers-reduced-motion`: show the finished state, no movement.

## Voice

Plain, short, concrete. Say what it does ("the agent edits the page you are editing, and neither
overwrites the other"), not adjectives. No "revolutionary", no "AI-powered" as a claim.

## Do not

- No gradients of purple and blue, no glow everywhere, no glassmorphism.
- No more than one lime element competing in a viewport besides the agent's cursor.
- No stock illustrations: every visual is the canvas, artboards and cursors.

## Decisions log

- 2026-12-22: Review links use the Studio's theme, not the site's: the review page is the same
  canvas, without editing.
- 2026-12-22: Anyone with a review link can view the designs and the comments. Commenting needs a
  sign-in with Google or GitHub, asked for only when the person sends, and the draft is kept.
- 2026-12-22: A review link shows a fixed copy until its owner updates it, so people comment on the
  same version. The owner can resolve or delete any comment.
- 2026-12-22: A proposal's caption goes under its name, above the artboard: below it, a long page
  would hide it. Two lines at most, the whole text on hover.
- 2026-12-22: The current design shows a gray tag, since blue means selected. Keep this leaves it in
  place unless the person checks the box, so nobody loses it by accident.
- 2026-12-23: The versions of a screen for several platforms share one frame, one name and one
  notice, and always move together: phones first, then the windows. Any change marks the others as
  behind: a notice too many costs less than a screen left out of date unseen. Proposals stay
  outside the frame.
- 2026-12-23: Each version shows in its device, drawn in full (body, camera, title bar), so the
  platform reads without its name. The device is never part of the design: people can hide it, and
  exports leave it out.
