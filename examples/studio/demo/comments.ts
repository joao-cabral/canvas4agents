// The comments already on the demo: people of the Orbit team pinning notes to elements, some
// answered by the agent. A comment's `path` is the element's position under <body> (child indexes
// joined by dots, as the canvas bridge computes it), found here from a CSS selector by parsing the
// artboard's HTML the way the browser will.
import type { CanvasComment, CanvasCommentReply } from 'canvas4agents/react'

type Pin = {
  id: string
  artboardId: string
  /** The element the comment is about, in the artboard's HTML. */
  selector: string
  /** Its name as the canvas labels it (Heading 1, Group, Text…). */
  label: string
  body: string
  authorName: string
  createdAt: string
  resolvedAt?: string
  replies?: CanvasCommentReply[]
}

const agent = (id: string, body: string, createdAt: string): CanvasCommentReply => ({
  id,
  author: 'assistant',
  authorName: 'Agent',
  body,
  createdAt,
})

export const LANDING_PINS: Pin[] = [
  {
    id: 'c-hero-title',
    artboardId: 'landing',
    selector: '.hero .container > h1',
    label: 'Heading 1',
    body: 'The headline wrapped to three lines at 1280. Can we keep it to two without making it much smaller?',
    authorName: 'Maya (Design)',
    createdAt: '2026-12-15T10:24:00.000Z',
    replies: [
      agent(
        'r-hero-title',
        'Set it to 72px with a 1080px max width: it now sits on two lines at 1280 and 1440, and "the minute" keeps the signal color.',
        '2026-12-15T10:31:00.000Z',
      ),
    ],
  },
  {
    id: 'c-pricing-featured',
    artboardId: 'landing',
    selector: '.plans [data-component="PricingCard"][data-variant="Featured"]',
    label: 'Group',
    body: 'Growth should say "Most popular": 62% of new trials in November picked it.',
    authorName: 'Daniel (Growth)',
    createdAt: '2026-12-16T08:47:00.000Z',
    resolvedAt: '2026-12-16T09:20:00.000Z',
    replies: [
      agent(
        'r-pricing-featured',
        'Added the "Most popular" badge (Badge · Signal) to the Growth card and raised the card 12px above the other two.',
        '2026-12-16T08:52:00.000Z',
      ),
      {
        id: 'r-pricing-thanks',
        author: 'user',
        authorName: 'Daniel (Growth)',
        body: 'Perfect, thanks.',
        createdAt: '2026-12-16T09:19:00.000Z',
      },
    ],
  },
  {
    id: 'c-quote-release',
    artboardId: 'landing',
    selector: '.voices [data-variant="Large"] blockquote',
    label: 'Text',
    body: "Do we have Priya's signed release for this quote? Legal needs it before the page ships on Jan 6.",
    authorName: 'Inês (Marketing)',
    createdAt: '2026-12-17T14:02:00.000Z',
  },
]

export const APP_PINS: Pin[] = [
  {
    id: 'c-revenue-compare',
    artboardId: 'dashboard',
    selector: '[data-component="Chart"][data-variant="Area"]',
    label: 'Group',
    body: 'The comparison line disappears next to the orange area. Try dashed indigo instead of grey?',
    authorName: 'Maya (Design)',
    createdAt: '2026-12-17T16:40:00.000Z',
    replies: [
      agent(
        'r-revenue-compare',
        'Switched the previous period to a 1.5px dashed indigo line and added it to the legend, so the two periods read side by side.',
        '2026-12-17T16:44:00.000Z',
      ),
    ],
  },
  {
    id: 'c-at-risk',
    artboardId: 'customers',
    selector: '[data-component="Alert"]',
    label: 'Group',
    body: 'Can "Review accounts" open the At risk tab already filtered to renewals in the next 60 days?',
    authorName: 'Leo (Product)',
    createdAt: '2026-12-18T09:15:00.000Z',
  },
]

/** The path of an element from <body>: its index among its parent's children, then the next… */
function pathOf(element: Element, body: Element): string {
  const steps: number[] = []
  for (let at: Element | null = element; at && at !== body; at = at.parentElement) {
    const parent: Element | null = at.parentElement
    if (!parent) break
    steps.unshift(Array.prototype.indexOf.call(parent.children, at))
  }
  return steps.join('.')
}

/**
 * The pins as comments of a file, each pinned to its element in the artboard's HTML. Needs a
 * browser (DOMParser); elsewhere there are none.
 */
export function pinComments(
  pins: readonly Pin[],
  artboards: readonly { id: string; html: string }[],
): CanvasComment[] {
  if (typeof DOMParser === 'undefined') return []
  const parser = new DOMParser()
  const documents = new Map<string, Document>()
  const comments: CanvasComment[] = []
  for (const pin of pins) {
    const artboard = artboards.find((entry) => entry.id === pin.artboardId)
    if (!artboard) continue
    const document =
      documents.get(artboard.id) ?? parser.parseFromString(artboard.html, 'text/html')
    documents.set(artboard.id, document)
    const element = document.querySelector(pin.selector)
    if (!element) continue
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim()
    comments.push({
      id: pin.id,
      artboardId: pin.artboardId,
      path: pathOf(element, document.body),
      target: {
        tag: element.tagName.toLowerCase(),
        label: pin.label,
        text: text.length > 160 ? `${text.slice(0, 160)}…` : text,
      },
      body: pin.body,
      authorName: pin.authorName,
      createdAt: pin.createdAt,
      resolvedAt: pin.resolvedAt ?? null,
      ...(pin.replies ? { replies: pin.replies } : {}),
    })
  }
  return comments
}
