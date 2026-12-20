// A PDF with selectable text, through the browser's own print dialog ("Save as PDF"): the page
// prints on one sheet of its own size, backgrounds included. Only for a person at the browser:
// the dialog cannot be skipped, so the agent's exports use the image PDF.
import { isolateHtml } from '../srcdoc.js'

export type PrintOptions = {
  /** Page width in px. */
  width: number
  /** Page height in px (the content's; longer pages break onto more sheets). */
  height: number
  /** The document title, which browsers offer as the PDF's file name. */
  title?: string
}

/** Tallest sheet in px: 200 in, the largest page PDF viewers open. */
const MAX_SHEET_PX = 19_200

const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Opens the print dialog on the HTML, in a hidden sandboxed iframe (its scripts run there, as on
 * the canvas, never in the host). Resolves when the dialog closes.
 */
export function printHtml(html: string, options: PrintOptions): Promise<void> {
  const width = Math.max(1, Math.round(options.width))
  const height = Math.max(1, Math.min(MAX_SHEET_PX, Math.round(options.height)))
  const head = [
    options.title ? `<title>${escapeText(options.title)}</title>` : '',
    `<style>@page{size:${width}px ${height}px;margin:0}`,
    'html{-webkit-print-color-adjust:exact;print-color-adjust:exact}',
    `@media print{html,body{width:${width}px}}</style>`,
    // `print()` blocks until the dialog closes; then the host removes the frame.
    '<script>addEventListener("load",function(){setTimeout(function(){print();parent.postMessage({__c4aPrinted:1},"*")},250)})</script>',
  ].join('')
  const withHead = /<\/head>/i.test(html)
    ? html.replace(/<\/head>/i, `${head}</head>`)
    : `${head}${html}`
  return new Promise((resolve) => {
    const frame = document.createElement('iframe')
    // Modals: `print()` is one. No same origin: the page still cannot reach the host.
    frame.setAttribute('sandbox', 'allow-scripts allow-modals')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    Object.assign(frame.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${width}px`,
      height: '10px',
      border: '0',
      opacity: '0',
      pointerEvents: 'none',
      zIndex: '-2147483647',
    })
    const done = () => {
      window.removeEventListener('message', onMessage)
      clearTimeout(timer)
      frame.remove()
      resolve()
    }
    const onMessage = (event: MessageEvent) => {
      if (
        event.source === frame.contentWindow &&
        (event.data as { __c4aPrinted?: number })?.__c4aPrinted
      ) {
        done()
      }
    }
    // A browser that never answers (print blocked): the frame goes after a while all the same.
    const timer = setTimeout(done, 10 * 60_000)
    window.addEventListener('message', onMessage)
    frame.srcdoc = isolateHtml(withHead)
    document.body.appendChild(frame)
  })
}
