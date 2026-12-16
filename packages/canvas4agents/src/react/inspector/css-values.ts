import type { ArtboardNode, ArtboardStyleScope } from '../../protocol.js'
import type { CanvasFont } from '../host.js'

/**
 * Conversions between the inspector's controls and the artboard's CSS. All pure: the panel reads
 * the bridge's descriptor (`ArtboardNode`) and gives back declarations for `applyStyle`.
 */

export type Declarations = Record<string, string>
export type DeclarationChanges = Record<string, string | null>

/** Class of the mobile rule the bridge creates per element (`<prefix>r-xxxxxx`). */
const MOBILE_CLASS = /^[a-z][a-z0-9]{0,15}r-[a-z0-9]{4,12}$/
const IMPORTANT = /\s*!important\s*$/i

/**
 * Code tab text → declarations. Takes what a person types ("color: red; padding: 8px"), with or
 * without a trailing `;` and one per line; a `;` inside `url(...)` or quotes does not split. A line
 * without `:` or with an invalid name is ignored (the rest counts).
 */
export function parseDeclarations(text: string): Declarations {
  const out: Declarations = {}
  for (const chunk of splitTopLevel(text.replace(/\/\*[\s\S]*?\*\//g, ''), ';\n')) {
    const colon = chunk.indexOf(':')
    if (colon < 0) continue
    const name = chunk.slice(0, colon).trim().toLowerCase()
    const value = chunk.slice(colon + 1).trim()
    if (!/^-{0,2}[a-z][a-z0-9-]*$/.test(name) || !value || /[{}<]/.test(value)) continue
    out[name] = value
  }
  return out
}

function splitTopLevel(text: string, separators: string) {
  const parts: string[] = []
  let depth = 0
  let quote = ''
  let current = ''
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '(') {
      depth++
    } else if (char === ')') {
      depth = Math.max(0, depth - 1)
    } else if (depth === 0 && separators.includes(char)) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

export function formatDeclarations(declarations: Declarations) {
  return Object.entries(declarations)
    .map(([name, value]) => `${name}: ${value};`)
    .join('\n')
}

/** What to change to go from `before` to `after`: a name that left becomes `null` (remove). */
export function diffDeclarations(before: Declarations, after: Declarations): DeclarationChanges {
  const changes: DeclarationChanges = {}
  for (const name of Object.keys(before)) if (!(name in after)) changes[name] = null
  for (const [name, value] of Object.entries(after))
    if (before[name] !== value) changes[name] = value
  return changes
}

/** Drops the `!important` the bridge puts on mobile rules (the panel does not show it). */
function stripImportant(declarations: Declarations): Declarations {
  return Object.fromEntries(
    Object.entries(declarations).map(([name, value]) => [name, value.replace(IMPORTANT, '')]),
  )
}

function mobileClassOf(node: Pick<ArtboardNode, 'classes'>) {
  return node.classes.find((name) => MOBILE_CLASS.test(name))
}

/** The element's own declarations in the scope: its `style=""`, or its mobile rule. */
export function ownDeclarations(node: ArtboardNode, scope: ArtboardStyleScope): Declarations {
  if (scope === 'base') return { ...node.inline }
  const name = mobileClassOf(node)
  const rule = name ? node.rules.find((entry) => entry.selector === `.${name}`) : undefined
  return rule ? stripImportant(rule.declarations) : {}
}

/** Page rules matching the element, without the mobile rule the panel manages. */
export function pageRules(node: ArtboardNode) {
  const name = mobileClassOf(node)
  return node.rules.filter((rule) => !name || rule.selector !== `.${name}`)
}

/**
 * Value the panel shows: the declared one (in the scope, in `style=""`, in the last rule with the
 * property, `!important` first) and, without a declaration, the computed one. Declared first
 * because the computed value loses intent (`100%` and `auto` become px). Selector specificity is
 * not considered: an approximation that holds for pages styled by class.
 */
export function declaredValue(
  node: ArtboardNode,
  property: string,
  scope: ArtboardStyleScope,
  { computed = true }: { computed?: boolean } = {},
) {
  const own = ownDeclarations(node, scope)[property]
  if (own) return own
  if (scope === 'mobile' && node.inline[property])
    return node.inline[property].replace(IMPORTANT, '')
  let found: string | undefined
  let important = false
  for (const rule of pageRules(node)) {
    const value = rule.declarations[property]
    if (!value) continue
    const isImportant = IMPORTANT.test(value)
    if (important && !isImportant) continue
    found = value.replace(IMPORTANT, '')
    important = isImportant
  }
  return found ?? (computed ? (node.styles[property] ?? '') : '')
}

export type Length = { amount: number; unit: string }

const LENGTH_UNITS = ['px', '%', 'rem', 'em', 'vh', 'vw'] as const

/** "24px" → { 24, 'px' }; "1.5" → { 1.5, '' }; a keyword, `var()` or `calc()` → `null`. */
export function parseLength(value: string): Length | null {
  const match = /^\s*(-?\d*\.?\d+)\s*([a-z%]*)\s*$/i.exec(value)
  if (!match) return null
  return { amount: Number(match[1]), unit: (match[2] ?? '').toLowerCase() }
}

/** Rounds without `0.30000000000000004` and without useless decimals. */
export function formatNumber(amount: number) {
  return String(Math.round(amount * 100) / 100)
}

/**
 * Input of a field with a unit → CSS value, or `null` when unusable. A bare number gets
 * `defaultUnit` (px for sizes; none for opacity, weight, line height). Keywords and functions
 * (`auto`, `var(--x)`, `calc(...)`) pass as they are.
 */
export function normalizeLength(
  input: string,
  { defaultUnit = 'px', keywords = ['auto'] }: { defaultUnit?: string; keywords?: string[] } = {},
): string | null {
  const value = input.trim().toLowerCase()
  if (!value) return null
  if (keywords.includes(value)) return value
  if (/^(var|calc|min|max|clamp)\(.*\)$/.test(value) && !/[;{}<]/.test(value)) return input.trim()
  const length = parseLength(value)
  if (!length) return null
  if (!length.unit) return `${formatNumber(length.amount)}${defaultUnit}`
  return [...LENGTH_UNITS, 'ch', 'svh', 'dvh'].includes(length.unit)
    ? `${formatNumber(length.amount)}${length.unit}`
    : null
}

/** `rgb()`/`rgba()`/`#rgb`/`#rrggbb` → `#rrggbb` (what `<input type=color>` takes). */
export function toHex(color: string): string | null {
  const value = color.trim().toLowerCase()
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(value)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  const long = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(value)
  if (long) return `#${long[1]}`
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value)
  if (!rgb) return null
  return `#${[rgb[1], rgb[2], rgb[3]]
    .map((channel) => Math.min(255, Number(channel)).toString(16).padStart(2, '0'))
    .join('')}`
}

/** A fully transparent color (the computed value of "no background"). */
function isTransparent(color: string) {
  const value = color.replace(/\s/g, '').toLowerCase()
  return value === 'transparent' || /^rgba\(\d+,\d+,\d+,0\)$/.test(value) || value === ''
}

/** Looks like a color? Decides the variable editor in the Tweaks tab. */
export function looksLikeColor(value: string) {
  const v = value.trim().toLowerCase()
  return /^#[0-9a-f]{3,8}$/.test(v) || /^(rgb|rgba|hsl|hsla|oklch|lab|lch)\(/.test(v)
}

export type SizeMode = 'fixed' | 'hug' | 'fill'

/** Width/height mode from the declared value. */
export function sizeMode(value: string): SizeMode {
  const v = value.trim().toLowerCase()
  if (v === '100%' || v === 'stretch' || v === '-webkit-fill-available') return 'fill'
  if (!v || v === 'auto' || v === 'fit-content' || v === 'max-content' || v === 'min-content') {
    return 'hug'
  }
  return 'fixed'
}

/** Declaration for a size mode; `fixed` starts from the current size on screen. */
export function sizeForMode(mode: SizeMode, currentPx: number, axis: 'width' | 'height') {
  if (mode === 'fill') return '100%'
  if (mode === 'hug') return axis === 'width' ? 'fit-content' : 'auto'
  return `${Math.round(currentPx)}px`
}

export type LayoutMode = 'none' | 'flex' | 'grid'

export function layoutMode(display: string): LayoutMode {
  if (display === 'flex' || display === 'inline-flex') return 'flex'
  if (display === 'grid' || display === 'inline-grid') return 'grid'
  return 'none'
}

export const SIDES = ['top', 'right', 'bottom', 'left'] as const
export type Side = (typeof SIDES)[number]

/** The four sides of `padding`/`margin`, and whether they are equal (one field in the panel). */
export function boxSides(node: ArtboardNode, box: 'padding' | 'margin', scope: ArtboardStyleScope) {
  const values = SIDES.map((side) => declaredValue(node, `${box}-${side}`, scope) || '0px')
  return { values, uniform: values.every((value) => value === values[0]) }
}

/** Change of one side (or all): always the longhands, which is what the bridge reads back. */
export function boxChanges(box: 'padding' | 'margin', value: string, side?: Side) {
  const changes: DeclarationChanges = { [box]: null }
  for (const each of SIDES) {
    if (!side || side === each) changes[`${box}-${each}`] = value
  }
  return changes
}

export const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const
export type Corner = (typeof CORNERS)[number]

export function radiusCorners(node: ArtboardNode, scope: ArtboardStyleScope) {
  const values = CORNERS.map(
    (corner) => declaredValue(node, `border-${corner}-radius`, scope) || '0px',
  )
  return { values, uniform: values.every((value) => value === values[0]) }
}

export function radiusChanges(value: string, corner?: Corner) {
  const changes: DeclarationChanges = { 'border-radius': null }
  for (const each of CORNERS) {
    if (!corner || corner === each) changes[`border-${each}-radius`] = value
  }
  return changes
}

/** Position in a 3×3 grid (column and row 0..2) for `justify-content`/`align-items`. */
const FLEX_POSITIONS = ['flex-start', 'center', 'flex-end'] as const

function flexIndex(value: string) {
  if (value === 'center') return 1
  if (value === 'flex-end' || value === 'end' || value === 'right') return 2
  return 0
}

/**
 * Cell of the alignment grid. The grid is spatial (x = horizontal, y = vertical), as in design
 * tools: in a row the main axis is x, in a column it is y.
 */
export function flexCell(direction: string, justify: string, align: string) {
  const main = flexIndex(justify)
  const cross = flexIndex(align)
  return direction.startsWith('column') ? { x: cross, y: main } : { x: main, y: cross }
}

export function flexCellChanges(direction: string, x: number, y: number): DeclarationChanges {
  const column = direction.startsWith('column')
  return {
    'justify-content': FLEX_POSITIONS[column ? y : x] ?? 'flex-start',
    'align-items': FLEX_POSITIONS[column ? x : y] ?? 'flex-start',
  }
}

export type AlignTarget = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom'

/**
 * Aligns the element inside its flex parent. On the cross axis it is `align-self`; on the main
 * axis, an auto margin (the way to push one item to a side without touching its siblings).
 */
export function alignChanges(parentDirection: string, target: AlignTarget): DeclarationChanges {
  const column = parentDirection.startsWith('column')
  const horizontal = target === 'left' || target === 'center-x' || target === 'right'
  const position =
    target === 'left' || target === 'top'
      ? 'start'
      : target === 'right' || target === 'bottom'
        ? 'end'
        : 'center'
  if (horizontal === column) {
    return {
      'align-self':
        position === 'start' ? 'flex-start' : position === 'end' ? 'flex-end' : 'center',
    }
  }
  const [before, after] = horizontal
    ? ['margin-left', 'margin-right']
    : ['margin-top', 'margin-bottom']
  return {
    margin: null,
    [before]: position === 'start' ? '0px' : 'auto',
    [after]: position === 'end' ? '0px' : 'auto',
  }
}

export type FillKind = 'none' | 'color' | 'gradient' | 'image'

export type Gradient = { angle: number; from: string; to: string }

/** Two-color `linear-gradient(90deg, #fff, #000)`; other gradients are left to the Code tab. */
export function parseGradient(value: string): Gradient | null {
  const match =
    /^linear-gradient\(\s*(-?\d*\.?\d+)deg\s*,\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))(?:\s+[\d.]+%)?\s*,\s*(#[0-9a-f]{3,8}|rgba?\([^)]*\))(?:\s+[\d.]+%)?\s*\)$/i.exec(
      value.trim(),
    )
  if (!match?.[2] || !match[3]) return null
  return { angle: Number(match[1]), from: match[2], to: match[3] }
}

export function formatGradient({ angle, from, to }: Gradient) {
  return `linear-gradient(${formatNumber(angle)}deg, ${from}, ${to})`
}

export function imageUrl(value: string) {
  return /^url\(\s*["']?([^"')]+)["']?\s*\)$/.exec(value.trim())?.[1] ?? ''
}

/** A safe `url("…")`: only http(s) and no quotes that would close the function. */
export function cssUrl(url: string) {
  const clean = url.trim()
  if (!/^https?:\/\//i.test(clean) || /["'()\\\s]/.test(clean)) return null
  return `url("${clean}")`
}

export function fillKind(node: ArtboardNode, scope: ArtboardStyleScope): FillKind {
  const image = declaredValue(node, 'background-image', scope)
  if (image.startsWith('linear-gradient') || image.startsWith('radial-gradient')) return 'gradient'
  if (image.startsWith('url(')) return 'image'
  return isTransparent(declaredValue(node, 'background-color', scope)) ? 'none' : 'color'
}

export const SHADOW_PRESETS = {
  none: 'none',
  sm: '0 1px 2px rgba(0, 0, 0, 0.08)',
  md: '0 4px 12px rgba(0, 0, 0, 0.12)',
  lg: '0 12px 32px rgba(0, 0, 0, 0.18)',
} as const
export type ShadowPreset = keyof typeof SHADOW_PRESETS | 'custom'

export function shadowPreset(value: string): ShadowPreset {
  const v = value.trim()
  if (!v || v === 'none') return 'none'
  const names = ['sm', 'md', 'lg'] as const satisfies readonly (keyof typeof SHADOW_PRESETS)[]
  return names.find((name) => SHADOW_PRESETS[name] === v) ?? 'custom'
}

/** Main family of `font-family` without quotes: what the panel's list compares. */
export function primaryFamily(value: string) {
  const first = splitTopLevel(value, ',')[0] ?? ''
  return first.trim().replace(/^["']|["']$/g, '')
}

/** `font-family` value of a host font, with its fallback. */
export function fontFamilyValue(font: CanvasFont) {
  return `"${font.family}", ${font.fallback ?? 'sans-serif'}`
}
