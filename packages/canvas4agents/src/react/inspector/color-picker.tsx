import { type CSSProperties, createContext, type RefObject, useContext, useState } from 'react'
import type { CanvasCopy } from '../i18n/index.js'
import { DEFAULT_PALETTE, normalizeColor, pageColors, typedColor } from './colors.js'

export type ColorPickerCopy = CanvasCopy['colorPicker']

/**
 * What a color field cannot know by itself: the HTML of the artboard it edits (for the colors the
 * page already uses) and the picker's copy. Provided by the canvas and the inspector.
 */
export type ColorFieldScope = { pageHtml?: () => string; copy: ColorPickerCopy }

export const ColorFieldContext = createContext<ColorFieldScope | null>(null)

export function useColorFieldScope() {
  return useContext(ColorFieldContext)
}

export type ColorPickerPanelProps = {
  /** The field's value: a color, or `var(--name)`. */
  value: string
  /** `:root` variables of the artboard (`--name` → value). */
  variables: Record<string, string>
  pageHtml?: string
  palette?: readonly string[]
  /** The field's native `type=color` input, opened by "More". Absent: no "More". */
  native?: RefObject<HTMLInputElement | null>
  copy: ColorPickerCopy
  onCommit: (value: string) => void
  isColor: (value: string) => boolean
}

/**
 * The in-page picker of a color field: the page's color variables and literal colors, a palette,
 * a hex field and "More" (the browser's picker). A choice commits like a typed color.
 */
export function ColorPickerPanel({
  value,
  variables,
  pageHtml = '',
  palette = DEFAULT_PALETTE,
  native,
  copy,
  onCommit,
  isColor,
}: ColorPickerPanelProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const colors = pageColors(pageHtml, variables)
  const current = value.trim()
  const currentVariable = /^var\((--[\w-]+)\)$/.exec(current)?.[1]
  const currentHex = currentVariable ? undefined : normalizeColor(current)
  const typed = draft === null ? undefined : typedColor(draft)

  const swatch = (color: string, label: string, commit: string, pressed: boolean) => (
    <button
      aria-label={label}
      aria-pressed={pressed}
      className="c4a-picker-swatch"
      key={label}
      onClick={() => onCommit(commit)}
      style={{ '--c4a-swatch': color } as CSSProperties}
      title={label}
      type="button"
    />
  )

  return (
    <div className="c4a-picker">
      {colors.variables.length || colors.literals.length ? (
        <>
          <p className="c4a-picker-heading">{copy.thisPage}</p>
          <div className="c4a-picker-grid">
            {colors.variables.map(([name, color]) =>
              swatch(color, `var(${name})`, `var(${name})`, currentVariable === name),
            )}
            {colors.literals.map((color) => swatch(color, color, color, currentHex === color))}
          </div>
        </>
      ) : null}
      <p className="c4a-picker-heading">{copy.palette}</p>
      <div className="c4a-picker-grid">
        {palette.map((color) => swatch(color, color, color, currentHex === normalizeColor(color)))}
        {swatch('transparent', 'transparent', 'transparent', current === 'transparent')}
      </div>
      <div className="c4a-picker-row">
        <span
          className="c4a-picker-preview"
          style={
            {
              '--c4a-swatch':
                (typed && normalizeColor(typed)) ??
                (currentVariable ? variables[currentVariable] : undefined) ??
                currentHex ??
                'transparent',
            } as CSSProperties
          }
        />
        <input
          aria-label={copy.hex}
          className="c4a-input"
          onBlur={() => setDraft(null)}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !typed) return
            event.preventDefault()
            if (isColor(typed)) onCommit(typed)
            setDraft(null)
          }}
          placeholder="#rrggbb"
          spellCheck={false}
          value={draft ?? (currentVariable ? `var(${currentVariable})` : (currentHex ?? current))}
        />
        {native ? (
          <button
            className="c4a-picker-more"
            onClick={() => {
              try {
                native.current?.showPicker()
              } catch {
                native.current?.click()
              }
            }}
            title={copy.moreTitle}
            type="button"
          >
            {copy.more}
          </button>
        ) : null}
      </div>
    </div>
  )
}
