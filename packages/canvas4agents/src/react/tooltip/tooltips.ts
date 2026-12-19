// Tooltips from one set of document listeners: any element with `data-tooltip` (and
// `data-tooltip-keys` for its shortcut), and buttons by their `title` or, for icon buttons,
// `aria-label`. The element's `title` moves to `data-c4a-title` while the pointer is on it (the
// browser's own tooltip never starts; some embeds do not show it at all) and comes back when it
// leaves. The tooltip lives in the top layer (`popover`) and ignores the pointer.
import { formatKeys, placeTooltip, tooltipContent } from './tooltip-text.js'

export type TooltipOptions = {
  /**
   * Only elements inside this selector get a tooltip (`data-tooltip` always does). Default: every
   * element with a title or an icon button's label.
   */
  scope?: string
  /** A tooltip showed (`true`) or hid (`false`): for hosts that must ask their window to redraw. */
  onChange?: (shown: boolean) => void
}

const DELAY_MS = 400
/** Moving to the next button within this long after a tooltip hid shows its tooltip at once. */
const WARM_MS = 300
const SAVED_TITLE = 'data-c4a-title'
const CANDIDATE =
  '[data-tooltip], [title], [data-c4a-title], button[aria-label], [role="button"][aria-label]'

function candidateOf(
  target: EventTarget | null,
  scope: string | undefined,
): HTMLElement | undefined {
  if (!(target instanceof Element)) return undefined
  const element = target.closest<HTMLElement>(CANDIDATE)
  if (!element || element instanceof HTMLIFrameElement || element.closest('[data-no-tooltip]'))
    return
  if (scope && !element.hasAttribute('data-tooltip') && !element.closest(scope)) return
  return element
}

function contentOf(element: HTMLElement) {
  return tooltipContent({
    tooltip: element.dataset.tooltip,
    keys: element.dataset.tooltipKeys,
    title: element.getAttribute('title') ?? element.getAttribute(SAVED_TITLE),
    ariaLabel: element.getAttribute('aria-label'),
    hasText: Boolean(element.textContent?.trim()),
  })
}

let installs = 0

/** Installs the tooltips on this document; returns the cleanup. */
export function installTooltips(
  doc: Document = document,
  options: TooltipOptions = {},
): () => void {
  const { scope, onChange } = options
  const view = doc.defaultView ?? window
  const mac = /Mac|iPhone|iPad/.test(view.navigator.platform || view.navigator.userAgent)
  const tip = doc.createElement('div')
  tip.className = 'c4a-tooltip'
  tip.id = `c4a-tooltip-${++installs}`
  tip.setAttribute('role', 'tooltip')
  const usesPopover = 'showPopover' in tip
  if (usesPopover) tip.setAttribute('popover', 'manual')
  doc.body.append(tip)

  let current: HTMLElement | undefined
  /** The element pressed (or scrolled, typed on): no tooltip until the pointer leaves it. */
  let quiet: HTMLElement | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let shown = false
  let hiddenAt = 0
  let described = false

  const takeTitle = (element: HTMLElement) => {
    const title = element.getAttribute('title')
    if (title === null) return
    element.setAttribute(SAVED_TITLE, title)
    element.removeAttribute('title')
  }
  const giveTitle = (element: HTMLElement) => {
    const saved = element.getAttribute(SAVED_TITLE)
    if (saved === null) return
    element.removeAttribute(SAVED_TITLE)
    // React may have set a new title meanwhile: that one wins.
    if (!element.hasAttribute('title')) element.setAttribute('title', saved)
  }

  const hide = () => {
    clearTimeout(timer)
    timer = undefined
    if (!shown) return
    shown = false
    hiddenAt = performance.now()
    if (usesPopover) {
      try {
        tip.hidePopover()
      } catch {}
    }
    tip.removeAttribute('data-open')
    if (described && current) current.removeAttribute('aria-describedby')
    described = false
    onChange?.(false)
  }

  const show = () => {
    timer = undefined
    const element = current
    if (!element?.isConnected || element === quiet) return
    takeTitle(element)
    const content = contentOf(element)
    if (!content) return
    tip.replaceChildren(doc.createTextNode(content.text))
    if (content.keys) {
      const keys = doc.createElement('kbd')
      keys.textContent = formatKeys(content.keys, mac)
      tip.append(keys)
    }
    if (usesPopover) {
      try {
        tip.showPopover()
      } catch {}
    }
    tip.setAttribute('data-open', '')
    const anchor = element.getBoundingClientRect()
    const place = placeTooltip(
      anchor,
      { width: tip.offsetWidth, height: tip.offsetHeight },
      { width: view.innerWidth, height: view.innerHeight },
    )
    tip.style.left = `${place.left}px`
    tip.style.top = `${place.top}px`
    tip.dataset.side = place.side
    if (
      !element.hasAttribute('aria-describedby') &&
      content.text !== element.getAttribute('aria-label')
    ) {
      element.setAttribute('aria-describedby', tip.id)
      described = true
    }
    shown = true
    onChange?.(true)
  }

  const leave = () => {
    hide()
    if (current) giveTitle(current)
    current = undefined
    quiet = undefined
  }

  const enter = (element: HTMLElement, delay: number) => {
    if (element === current) return
    const warm = shown || performance.now() - hiddenAt < WARM_MS
    leave()
    current = element
    // At once, before the browser's own tooltip starts its timer.
    takeTitle(element)
    timer = setTimeout(show, warm ? 0 : delay)
  }

  const onOver = (event: PointerEvent) => {
    const element = candidateOf(event.target, scope)
    if (element) enter(element, DELAY_MS)
    else if (current) leave()
  }
  const onOut = (event: PointerEvent) => {
    if (!current) return
    const to = event.relatedTarget
    if (to instanceof Node && current.contains(to)) return
    if (candidateOf(to, scope) === current) return
    leave()
  }
  /** A press, a wheel, a scroll or a key: the tooltip goes and stays away from this element. */
  const silence = () => {
    hide()
    quiet = current
  }
  const onFocusIn = (event: FocusEvent) => {
    const element = candidateOf(event.target, scope)
    if (!element?.matches(':focus-visible')) return
    enter(element, DELAY_MS)
  }
  const onFocusOut = (event: FocusEvent) => {
    if (current && event.target === current) leave()
  }

  // The element went away (its bar closed, a re-render replaced it).
  const observer = new MutationObserver(() => {
    if (current && !current.isConnected) {
      hide()
      current = undefined
      quiet = undefined
    }
  })
  observer.observe(doc.body, { childList: true, subtree: true })

  const listen = { capture: true, passive: true } as const
  doc.addEventListener('pointerover', onOver, listen)
  doc.addEventListener('pointerout', onOut, listen)
  doc.addEventListener('pointerdown', silence, listen)
  doc.addEventListener('wheel', silence, listen)
  doc.addEventListener('scroll', silence, listen)
  doc.addEventListener('keydown', silence, listen)
  doc.addEventListener('focusin', onFocusIn, listen)
  doc.addEventListener('focusout', onFocusOut, listen)
  view.addEventListener('blur', leave)
  return () => {
    leave()
    observer.disconnect()
    doc.removeEventListener('pointerover', onOver, listen)
    doc.removeEventListener('pointerout', onOut, listen)
    doc.removeEventListener('pointerdown', silence, listen)
    doc.removeEventListener('wheel', silence, listen)
    doc.removeEventListener('scroll', silence, listen)
    doc.removeEventListener('keydown', silence, listen)
    doc.removeEventListener('focusin', onFocusIn, listen)
    doc.removeEventListener('focusout', onFocusOut, listen)
    view.removeEventListener('blur', leave)
    tip.remove()
  }
}
