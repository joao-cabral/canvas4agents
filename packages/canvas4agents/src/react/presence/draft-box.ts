// The placeholder of an artboard an agent is still writing: a box at its world rect through the
// camera (it follows pan and zoom like an artboard), a shimmering skeleton, and a read-only preview
// of the HTML written so far. The preview runs in a sandboxed frame without scripts and with an
// opaque origin, is never edited or saved, and is rendered into a hidden frame first, shown once
// it has loaded, so updates do not flicker.
import { PREVIEW_MS } from './drafts.js'

export type DraftBoxRect = {
  left: number
  top: number
  width: number
  height: number
  zoom: number
}

const FADE_MS = 220

export const reducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** `element.animate` when the browser has it (test DOMs do not). */
export function animate(
  element: Element,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
): Animation | undefined {
  return typeof element.animate === 'function' ? element.animate(keyframes, options) : undefined
}

export class DraftBox {
  readonly element: HTMLDivElement
  readonly #header: HTMLDivElement
  readonly #page: HTMLDivElement
  readonly #skeleton: HTMLDivElement
  readonly #failure: HTMLDivElement
  readonly #frames: [HTMLIFrameElement, HTMLIFrameElement]
  /** The frame on screen; the other one loads the next render. */
  #front = 0
  /** The HTML each frame was last given. */
  readonly #htmlOf = new Map<HTMLIFrameElement, string>()
  #shown = ''
  #wanted = ''
  #loading = false
  #lastRender = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  #rect = ''
  #size = ''
  #removed = false

  constructor(parent: HTMLElement) {
    const element = document.createElement('div')
    element.className = 'c4a-draft'
    const header = document.createElement('div')
    header.className = 'c4a-draft-header'
    const page = document.createElement('div')
    page.className = 'c4a-draft-page'
    const skeleton = document.createElement('div')
    skeleton.className = 'c4a-draft-skeleton'
    skeleton.innerHTML =
      '<i style="width:38%;height:28px"></i><i style="width:72%"></i><i style="width:64%"></i>' +
      '<i style="width:100%;height:220px;margin-top:28px"></i><i style="width:56%"></i><i style="width:68%"></i>'
    const failure = document.createElement('div')
    failure.className = 'c4a-draft-failure'
    failure.hidden = true
    const frames = [this.#frame(), this.#frame()] as [HTMLIFrameElement, HTMLIFrameElement]
    page.append(skeleton, ...frames)
    element.append(header, page, failure)
    parent.append(element)
    this.element = element
    this.#header = header
    this.#page = page
    this.#skeleton = skeleton
    this.#failure = failure
    this.#frames = frames
    animate(element, [{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' })
  }

  #frame(): HTMLIFrameElement {
    const frame = document.createElement('iframe')
    // No scripts and an opaque origin: the partial page can neither run nor reach the host.
    frame.setAttribute('sandbox', '')
    frame.setAttribute('referrerpolicy', 'no-referrer')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.addEventListener('load', () => this.#loaded(frame))
    return frame
  }

  set name(name: string) {
    if (this.#header.textContent !== name) this.#header.textContent = name
  }

  /** Still being written: the shimmer runs over the preview. */
  set writing(on: boolean) {
    if (on) this.#page.dataset.writing = ''
    else delete this.#page.dataset.writing
  }

  /** The draft ended without its artboard: the box says why. */
  fail(text: string) {
    this.writing = false
    this.element.dataset.failed = ''
    this.#failure.textContent = text
    this.#failure.hidden = false
  }

  /** The HTML written so far; rendered at most every {@link PREVIEW_MS}. */
  set html(html: string) {
    if (this.#removed) return
    this.#wanted = html
    this.#schedule()
  }

  /** Places the box on screen: world px through the camera (`left`, `top` already in screen px). */
  place(rect: DraftBoxRect) {
    const key = `${rect.left},${rect.top},${rect.width * rect.zoom},${rect.height * rect.zoom}`
    if (key !== this.#rect) {
      this.#rect = key
      const style = this.element.style
      style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`
      style.width = `${rect.width * rect.zoom}px`
      style.height = `${rect.height * rect.zoom}px`
    }
    const size = `${rect.width},${rect.height},${rect.zoom}`
    if (size !== this.#size) {
      this.#size = size
      const style = this.#page.style
      style.width = `${rect.width}px`
      style.height = `${rect.height}px`
      style.transform = `scale(${rect.zoom})`
    }
  }

  /** Fades out and goes away; resolves when it is gone. */
  remove(): Promise<void> {
    if (this.#removed) return Promise.resolve()
    this.#removed = true
    clearTimeout(this.#timer)
    const done = () => this.element.remove()
    const fade = reducedMotion()
      ? undefined
      : animate(this.element, [{ opacity: 1 }, { opacity: 0 }], {
          duration: FADE_MS,
          easing: 'ease-in',
          fill: 'forwards',
        })
    if (!fade) {
      done()
      return Promise.resolve()
    }
    return fade.finished.then(done, done)
  }

  #schedule() {
    if (this.#removed || this.#loading || this.#timer || this.#wanted === this.#shown) return
    const wait = Math.max(0, this.#lastRender + PREVIEW_MS - performance.now())
    this.#timer = setTimeout(() => {
      this.#timer = undefined
      this.#render()
    }, wait)
  }

  #render() {
    if (this.#removed || this.#wanted === this.#shown) return
    this.#loading = true
    this.#lastRender = performance.now()
    const back = this.#frames[1 - this.#front] as HTMLIFrameElement
    this.#htmlOf.set(back, this.#wanted)
    back.srcdoc = this.#wanted
  }

  #loaded(frame: HTMLIFrameElement) {
    const html = this.#htmlOf.get(frame)
    // The blank first load can fire as the frame is attached, before the frames are set.
    if (this.#removed || html === undefined || frame === this.#frames[this.#front]) return
    const front = this.#frames[this.#front] as HTMLIFrameElement
    frame.dataset.front = ''
    delete front.dataset.front
    this.#front = 1 - this.#front
    this.#shown = html
    this.#loading = false
    // Once the page has a body, the preview replaces the skeleton.
    if (/<body[\s>]/i.test(this.#shown)) this.#skeleton.dataset.gone = ''
    this.#schedule()
  }
}
