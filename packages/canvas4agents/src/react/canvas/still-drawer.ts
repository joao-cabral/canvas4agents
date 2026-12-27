// Draws SVG copies of pages into images, in an iframe of its own that goes away when there is
// nothing left to draw. In the app's page the memory of each drawing stayed with it (50 pages with
// photos: 200 MB for good), and drawing stopped its frames. The iframe has an opaque origin and no
// network, and runs only the script below: the photos and fonts in the copies never reach a page.

export type DrawRequest = { svg: string; width: number; height: number; background: string }

/** A drawing takes longer than this only when something is wrong. */
const DRAW_MS = 10_000
/** Idle for this long, the iframe goes. */
const IDLE_MS = 1000

const SCRIPT = `
addEventListener('message', function (event) {
  if (event.source !== parent) return;
  var port = event.ports[0], job = event.data, image = new Image(), canvas = document.createElement('canvas');
  var done = function (answer) {
    image.onload = image.onerror = null;
    image.removeAttribute('src');
    canvas.width = canvas.height = 0;
    port.postMessage(answer);
    port.close();
  };
  image.onerror = function () { done({ error: 'render_failed' }); };
  image.onload = function () {
    image.decode().catch(function () {}).then(function () {
      canvas.width = job.width;
      canvas.height = job.height;
      var context = canvas.getContext('2d');
      context.fillStyle = job.background;
      context.fillRect(0, 0, job.width, job.height);
      context.drawImage(image, 0, 0, job.width, job.height);
      canvas.toBlob(function (blob) { done(blob ? { blob: blob } : { error: 'encode_failed' }); }, 'image/webp', 0.85);
    }).catch(function () { done({ error: 'tainted' }); });
  };
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(job.svg);
});`

const PAGE = `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; img-src data:; font-src data:; style-src 'unsafe-inline'"></head><body><script>${SCRIPT}</script></body></html>`

let current: { frame: HTMLIFrameElement; loaded: Promise<unknown> } | undefined
let idle: ReturnType<typeof setTimeout> | undefined
let holders = 0

function dismiss() {
  clearTimeout(idle)
  current?.frame.remove()
  current = undefined
}

function open() {
  clearTimeout(idle)
  if (current?.frame.isConnected) return current
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.title = 'Drawing'
  // In view, or the browser may put it to sleep, but unseen.
  Object.assign(frame.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '1px',
    height: '1px',
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
    zIndex: '-2147483647',
  })
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
  frame.srcdoc = PAGE
  document.body.append(frame)
  current = { frame, loaded }
  return current
}

function dismissLater() {
  clearTimeout(idle)
  if (!holders) idle = setTimeout(dismiss, IDLE_MS)
}

/**
 * Keeps the iframe open while artboards load one after the other to be drawn. Chrome puts isolated
 * iframes that exist together in one process, but one that opens as the last closes gets a new
 * process, and the old one takes seconds to go: 50 artboards had 33 processes at once, 1.9 GB
 * instead of 0.9. Returns the function that lets it go.
 */
export function holdDrawer(): () => void {
  holders++
  open()
  let held = true
  return () => {
    if (!held) return
    held = false
    holders--
    dismissLater()
  }
}

/** The image of an SVG document at a size, as WebP (PNG where the browser has no WebP encoder). */
export async function drawSvg(request: DrawRequest): Promise<Blob> {
  const drawer = open()
  let timer: ReturnType<typeof setTimeout> | undefined
  const { port1, port2 } = new MessageChannel()
  try {
    const answer = await Promise.race([
      drawer.loaded.then(
        () =>
          new Promise<{ blob?: unknown; error?: string }>((resolve) => {
            port1.onmessage = (event) => resolve(event.data)
            // An opaque origin has no name to post to; only the frame made above gets it.
            drawer.frame.contentWindow?.postMessage(request, '*', [port2])
          }),
      ),
      new Promise<{ blob?: undefined; error: string }>((resolve) => {
        timer = setTimeout(() => resolve({ error: 'timeout' }), DRAW_MS)
      }),
    ])
    if (!(answer.blob instanceof Blob)) {
      dismiss()
      throw new Error(answer.error ?? 'render_failed')
    }
    return answer.blob
  } finally {
    clearTimeout(timer)
    port1.close()
    dismissLater()
  }
}
