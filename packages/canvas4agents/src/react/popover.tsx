import {
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'

/**
 * Marks layers opened over the canvas (popovers, menus, the comment thread): while focus is in
 * one, the editor does not move it, and the wheel over one does not pan the canvas.
 */
export const OVERLAY_ATTRIBUTE = 'data-c4a-overlay'
export const OVERLAY_SELECTOR = `[${OVERLAY_ATTRIBUTE}], [role="dialog"], [role="menu"]`

export function overlayHasFocus() {
  const active = typeof document === 'undefined' ? null : document.activeElement
  return Boolean(active?.closest?.(OVERLAY_SELECTOR))
}

export function isOverlayEvent(event: Event) {
  return event.target instanceof Element && Boolean(event.target.closest(OVERLAY_SELECTOR))
}

const GAP = 6
const MARGIN = 8

/**
 * A popover opened from inside another (a color picker from a color field in a popover): it is
 * rendered in `document.body` too, so the outer one must not take a click in it for an outside
 * click and close.
 */
const NestedPopovers = createContext<((content: HTMLElement) => () => void) | null>(null)

type Side = 'top' | 'bottom'
type Align = 'start' | 'center' | 'end'

function place(anchor: DOMRect, content: DOMRect, side: Side, align: Align): CSSProperties {
  const below = anchor.bottom + GAP
  const above = anchor.top - GAP - content.height
  const fitsBelow = below + content.height <= window.innerHeight - MARGIN
  const fitsAbove = above >= MARGIN
  const top =
    side === 'top'
      ? fitsAbove || !fitsBelow
        ? above
        : below
      : fitsBelow || !fitsAbove
        ? below
        : above
  let left =
    align === 'start'
      ? anchor.left
      : align === 'end'
        ? anchor.right - content.width
        : anchor.left + anchor.width / 2 - content.width / 2
  left = Math.min(Math.max(MARGIN, left), window.innerWidth - MARGIN - content.width)
  // Neither below nor above has room (a short frame): it stays inside and scrolls.
  const maxHeight = Math.max(0, window.innerHeight - 2 * MARGIN)
  const clamped = Math.min(top, window.innerHeight - MARGIN - Math.min(content.height, maxHeight))
  return {
    position: 'fixed',
    top: Math.max(MARGIN, clamped),
    left: Math.max(MARGIN, left),
    maxHeight,
    ...(content.height >= maxHeight ? { overflowY: 'auto' as const } : {}),
  }
}

/** Where a popover goes (exported for tests). */
export const placePopover = place

export type PopoverProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The trigger; the popover is placed next to it. */
  anchor: RefObject<HTMLElement | null>
  children: ReactNode
  side?: Side
  align?: Align
  className?: string
  role?: 'dialog' | 'menu'
  label?: string
  /** Focus the first focusable element when it opens. Default true. */
  autoFocus?: boolean
}

/**
 * A layer anchored to a trigger, rendered in `document.body` (the canvas clips its content).
 * Closes on Escape, on a pointer down outside, and when focus moves into an artboard iframe.
 */
export function Popover({
  open,
  onOpenChange,
  anchor,
  children,
  side = 'bottom',
  align = 'start',
  className,
  role = 'dialog',
  label,
  autoFocus = true,
}: PopoverProps) {
  const content = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({ position: 'fixed', visibility: 'hidden' })
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange
  const nested = useRef(new Set<HTMLElement>())
  const registerInParent = useContext(NestedPopovers)
  // Every level up learns about it: a click two levels in is inside for all of them.
  const registerNested = useCallback(
    (element: HTMLElement) => {
      nested.current.add(element)
      const unregisterUp = registerInParent?.(element)
      return () => {
        nested.current.delete(element)
        unregisterUp?.()
      }
    },
    [registerInParent],
  )
  useEffect(() => {
    const element = content.current
    if (!open || !registerInParent || !element) return
    return registerInParent(element)
  }, [open, registerInParent])

  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const trigger = anchor.current?.getBoundingClientRect()
      const box = content.current?.getBoundingClientRect()
      if (trigger && box) setStyle(place(trigger, box, side, align))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [open, anchor, side, align])

  useEffect(() => {
    if (!open) return
    if (autoFocus) {
      const first = content.current?.querySelector<HTMLElement>(
        role === 'menu'
          ? '[role^="menuitem"]:not([disabled])'
          : 'input, textarea, select, button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      first?.focus({ preventScroll: true })
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && (content.current?.contains(target) || anchor.current?.contains(target))) return
      if (target && [...nested.current].some((element) => element.contains(target))) return
      onOpenChangeRef.current(false)
    }
    // Focus moving into an artboard: the page swallows the click, so outside clicks never arrive.
    const onBlur = () => {
      setTimeout(() => {
        if (document.activeElement instanceof HTMLIFrameElement) onOpenChangeRef.current(false)
      }, 0)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [open, anchor, autoFocus, role])

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onOpenChange(false)
        anchor.current?.focus({ preventScroll: true })
        return
      }
      if (role !== 'menu' || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
      event.preventDefault()
      const items = [
        ...(content.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])') ??
          []),
      ]
      const index = items.indexOf(document.activeElement as HTMLElement)
      const next = event.key === 'ArrowDown' ? index + 1 : index - 1
      items[(next + items.length) % items.length]?.focus()
    },
    [onOpenChange, anchor, role],
  )

  if (!open || typeof document === 'undefined') return null
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: the role is set by the caller (dialog or menu).
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: dialog and menu both take a label.
    <div
      aria-label={label}
      className={['c4a-root c4a-popover', className].filter(Boolean).join(' ')}
      onKeyDown={onKeyDown}
      ref={content}
      role={role}
      style={style}
      {...{ [OVERLAY_ATTRIBUTE]: '' }}
    >
      <NestedPopovers.Provider value={registerNested}>{children}</NestedPopovers.Provider>
    </div>,
    document.body,
  )
}

/** Open state and trigger ref for a {@link Popover}. */
export function usePopover() {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const id = useId()
  return { open, setOpen, anchor, id }
}

export type MenuItemProps = {
  onSelect: () => void
  children: ReactNode
  icon?: ReactNode
  shortcut?: string
  checked?: boolean
  disabled?: boolean
  danger?: boolean
}

/** A menu row. Pass `close` from the menu to close it after the action. */
export function MenuItem({
  onSelect,
  children,
  icon,
  shortcut,
  checked,
  disabled,
  danger,
}: MenuItemProps) {
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role is menuitemradio whenever `checked` is set.
    <button
      aria-checked={checked}
      className={['c4a-menu-item', danger ? 'c4a-danger' : ''].join(' ')}
      disabled={disabled}
      onClick={onSelect}
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      tabIndex={-1}
      type="button"
    >
      <span className="c4a-menu-icon">{icon}</span>
      <span className="c4a-menu-label">{children}</span>
      {shortcut ? <span className="c4a-menu-shortcut">{shortcut}</span> : null}
    </button>
  )
}

export function MenuSeparator() {
  return <hr className="c4a-menu-separator" />
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <div className="c4a-menu-group-label">{children}</div>
}
