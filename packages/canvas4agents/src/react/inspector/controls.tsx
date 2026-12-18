import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { useCanvasHost } from '../host.js'
import { CANVAS_EN_COLOR_PICKER } from '../i18n/en.js'
import { BracesIcon } from '../icons.js'
import { Popover, usePopover } from '../popover.js'
import { ColorPickerPanel, useColorFieldScope } from './color-picker.js'
import { typedColor } from './colors.js'
import { formatNumber, looksLikeColor, normalizeLength, parseLength, toHex } from './css-values.js'

/**
 * Inspector pieces: compact 28 px fields. Every field holds a draft while focused and only commits
 * on confirm (Enter, leaving the field): the selection comes back from the bridge after each
 * command and must not run over what the person is typing.
 */

export function Section({
  title,
  children,
  action,
}: {
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section className="c4a-section">
      <header>
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  )
}

/** Label on the left and controls on the right. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="c4a-field-row">
      <span className="c4a-field-label" title={label}>
        {label}
      </span>
      <div className="c4a-field-controls">{children}</div>
    </div>
  )
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="c4a-hint">{children}</p>
}

type Scrub = { step: number; min?: number; max?: number }

function clamp(amount: number, { min, max }: Scrub) {
  return Math.min(
    max ?? Number.POSITIVE_INFINITY,
    Math.max(min ?? Number.NEGATIVE_INFINITY, amount),
  )
}

/**
 * A value with a unit. A bare number gets the default unit (`normalize`); arrows add 1 (⇧ 10);
 * dragging the label sideways changes the number (scrub) with a live preview and commits ONCE on
 * release.
 */
export function ValueField({
  label,
  title,
  value,
  onCommit,
  onPreview,
  normalize = normalizeLength,
  scrub,
  disabled,
  placeholder,
}: {
  /** Short label inside the field ("W", "H", an icon); `title` is the accessible name. */
  label?: ReactNode
  title: string
  value: string
  onCommit: (value: string) => void
  onPreview?: (value: string) => void
  normalize?: (input: string) => string | null
  scrub?: Scrub
  disabled?: boolean
  placeholder?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const id = useId()
  const drag = useRef<{ x: number; amount: number; unit: string; last?: string } | null>(null)
  const frame = useRef(0)
  const onPreviewRef = useRef(onPreview)
  onPreviewRef.current = onPreview
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  function commit(input: string | null) {
    setDraft(null)
    if (input === null) return
    const next = normalize(input)
    if (next !== null && next !== value) onCommit(next)
  }

  function step(direction: 1 | -1, big: boolean) {
    const length = parseLength(value)
    if (!length || !scrub) return
    const amount = clamp(length.amount + direction * scrub.step * (big ? 10 : 1), scrub)
    onCommit(`${formatNumber(amount)}${length.unit}`)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit(draft)
    } else if (event.key === 'Escape') {
      setDraft(null)
      event.currentTarget.blur()
    } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && draft === null) {
      event.preventDefault()
      step(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey)
    }
  }

  const scrubbable = Boolean(scrub && !disabled && parseLength(value))
  function onPointerDown(event: PointerEvent<HTMLLabelElement>) {
    const length = parseLength(value)
    if (!scrubbable || !length || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, amount: length.amount, unit: length.unit }
  }
  function onPointerMove(event: PointerEvent<HTMLLabelElement>) {
    const from = drag.current
    if (!from || !scrub) return
    const amount = clamp(from.amount + Math.round((event.clientX - from.x) / 2) * scrub.step, scrub)
    const next = `${formatNumber(amount)}${from.unit}`
    if (next === from.last) return
    from.last = next
    setDraft(next)
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => onPreviewRef.current?.(next))
  }
  function onPointerUp() {
    const from = drag.current
    drag.current = null
    cancelAnimationFrame(frame.current)
    setDraft(null)
    if (from?.last && from.last !== value) onCommit(from.last)
  }

  return (
    <div className="c4a-value">
      {label ? (
        <label
          className="c4a-value-label"
          data-scrub={scrubbable || undefined}
          htmlFor={id}
          onPointerCancel={onPointerUp}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          title={title}
        >
          {label}
        </label>
      ) : null}
      <input
        aria-label={title}
        className="c4a-input"
        data-labelled={label ? true : undefined}
        disabled={disabled}
        id={id}
        onBlur={() => commit(draft)}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        spellCheck={false}
        title={title}
        value={draft ?? value}
      />
    </div>
  )
}

/** Free text (URL, alt, shadow): commits on confirm. */
export function TextField({
  title,
  value,
  onCommit,
  placeholder,
  disabled,
}: {
  title: string
  value: string
  onCommit: (value: string) => void
  placeholder?: string
  disabled?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  function commit() {
    if (draft !== null && draft !== value) onCommit(draft)
    setDraft(null)
  }
  return (
    <input
      aria-label={title}
      className="c4a-input"
      disabled={disabled}
      onBlur={commit}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit()
        } else if (event.key === 'Escape') {
          setDraft(null)
          event.currentTarget.blur()
        }
      }}
      placeholder={placeholder}
      spellCheck={false}
      title={title}
      value={draft ?? value}
    />
  )
}

export type SegmentOption<T extends string> = { value: T; label: string; icon?: ReactNode }

/** Exclusive buttons (mode, direction, text alignment). */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string
  options: SegmentOption<T>[]
  value: T | undefined
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of toggle buttons, not a form.
    <div aria-label={label} className="c4a-segmented" role="group">
      {options.map((option) => (
        <button
          aria-label={option.icon ? option.label : undefined}
          aria-pressed={option.value === value}
          disabled={disabled}
          key={option.value}
          onClick={() => onChange(option.value)}
          title={option.label}
          type="button"
        >
          {option.icon ?? option.label}
        </button>
      ))}
    </div>
  )
}

export function SelectField<T extends string>({
  title,
  value,
  options,
  onChange,
  disabled,
  placeholder,
}: {
  title: string
  value: T | undefined
  options: { value: T; label: string; style?: CSSProperties }[]
  onChange: (value: T) => void
  disabled?: boolean
  placeholder?: string
}) {
  const known = options.some((option) => option.value === value)
  return (
    <select
      aria-label={title}
      className="c4a-input c4a-select"
      disabled={disabled}
      onChange={(event) => {
        const option = options.find((candidate) => candidate.value === event.target.value)
        if (option) onChange(option.value)
      }}
      title={title}
      value={known ? value : ''}
    >
      {known ? null : (
        <option disabled value="">
          {placeholder ?? value ?? ''}
        </option>
      )}
      {options.map((option) => (
        <option key={option.value} style={option.style} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

const COLOR_INPUT =
  /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|oklch)\([^;{}<]*\)|var\(--[\w-]+\)|transparent|currentcolor|[a-z]{3,20})$/i

/**
 * Color: a swatch that opens the in-page picker (or the native one, see `CanvasHost.colorPicker`;
 * the native previews while dragging and commits on close), typed hex/rgb (a bare "ff0000" gets
 * its "#"), and the color variables of `:root` (`var(--brand)`), which keep the link with the
 * Tweaks tab.
 */
export function ColorField({
  title,
  value,
  variables,
  onCommit,
  onPreview,
  disabled,
  copy,
}: {
  title: string
  value: string
  variables: Record<string, string>
  onCommit: (value: string) => void
  onPreview?: (value: string) => void
  disabled?: boolean
  copy: { variables: string; noVariables: string }
}) {
  const picker = useRef<HTMLInputElement>(null)
  const commitRef = useRef(onCommit)
  commitRef.current = onCommit
  const menu = usePopover()
  const panel = usePopover()
  const host = useCanvasHost()
  const scope = useColorFieldScope()
  const inline = host.colorPicker !== 'native'
  const pickerCopy = scope?.copy ?? CANVAS_EN_COLOR_PICKER
  const variable = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1]
  const resolved = variable ? (variables[variable] ?? '') : value
  const hex = toHex(resolved) ?? '#000000'

  // React's `onChange` on `type=color` fires on every move (preview); the native `change` only
  // when the picker closes (commit).
  useEffect(() => {
    const input = picker.current
    if (!input) return
    const commit = () => commitRef.current(input.value)
    input.addEventListener('change', commit)
    return () => input.removeEventListener('change', commit)
  }, [])

  const colorVariables = Object.entries(variables).filter(([, entry]) => looksLikeColor(entry))

  return (
    <div className="c4a-color">
      {inline ? (
        <span className="c4a-swatch" data-picker="inline">
          <span style={{ background: resolved || 'transparent' }} />
          <input
            aria-hidden
            disabled={disabled}
            onChange={(event) => onPreview?.(event.currentTarget.value)}
            ref={picker}
            tabIndex={-1}
            type="color"
            value={hex}
          />
          <button
            aria-expanded={panel.open}
            aria-label={title}
            disabled={disabled}
            onClick={() => panel.setOpen(!panel.open)}
            ref={panel.anchor}
            title={title}
            type="button"
          />
        </span>
      ) : (
        <label className="c4a-swatch" title={title}>
          <span style={{ background: resolved || 'transparent' }} />
          <input
            aria-label={title}
            disabled={disabled}
            onChange={(event) => onPreview?.(event.currentTarget.value)}
            ref={picker}
            type="color"
            value={hex}
          />
        </label>
      )}
      {inline ? (
        <Popover
          anchor={panel.anchor}
          label={pickerCopy.label}
          onOpenChange={panel.setOpen}
          open={panel.open}
        >
          <ColorPickerPanel
            copy={pickerCopy}
            isColor={(next) => COLOR_INPUT.test(next)}
            native={host.systemColorPicker === false ? undefined : picker}
            onCommit={onCommit}
            pageHtml={scope?.pageHtml?.()}
            palette={host.colorPalette}
            value={value}
            variables={variables}
          />
        </Popover>
      ) : null}
      <TextField
        disabled={disabled}
        onCommit={(next) => {
          const color = typedColor(next)
          if (COLOR_INPUT.test(color)) onCommit(color)
        }}
        title={title}
        // An opaque rgb() (the computed value) shows as hex, as people type it.
        value={variable ? variable : /^rgb\(/.test(value.trim()) ? (toHex(value) ?? value) : value}
      />
      <button
        aria-label={copy.variables}
        aria-pressed={Boolean(variable)}
        className="c4a-icon-button"
        disabled={disabled}
        onClick={() => menu.setOpen(!menu.open)}
        ref={menu.anchor}
        title={copy.variables}
        type="button"
      >
        <BracesIcon size={14} />
      </button>
      <Popover
        align="end"
        anchor={menu.anchor}
        label={copy.variables}
        onOpenChange={menu.setOpen}
        open={menu.open}
      >
        {colorVariables.length ? (
          <ul className="c4a-variable-list">
            {colorVariables.map(([name, entry]) => (
              <li key={name}>
                <button
                  aria-pressed={name === variable}
                  onClick={() => {
                    onCommit(`var(${name})`)
                    menu.setOpen(false)
                  }}
                  type="button"
                >
                  <span className="c4a-variable-swatch" style={{ background: entry }} />
                  <span className="c4a-mono c4a-truncate">{name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="c4a-muted c4a-pad">{copy.noVariables}</p>
        )}
      </Popover>
    </div>
  )
}

/** A small icon button (per-side toggle, media). */
export function IconToggle({
  label,
  pressed,
  onClick,
  children,
  disabled,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={pressed}
      className="c4a-icon-button"
      disabled={disabled}
      onClick={onClick}
      title={label}
      type="button"
    >
      {children}
    </button>
  )
}
