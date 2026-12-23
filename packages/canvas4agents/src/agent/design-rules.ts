// The built-in design check: a few signs of generic, unfinished design that the HTML alone shows,
// and corners that do not follow the box around them (measured by an editor, see `LiveCorner`).
// Only what a rule can tell with few false alarms: what needs judgement is in the design skill,
// and contrast, palettes or gradients are left to the linter a host plugs in (`designCheck`).
import { type ChildNode, type Element, isTag, isText } from 'domhandler'
import type { DesignFinding } from './findings.js'
import type { LiveCorner } from './live.js'
import { pathOf } from './operations.js'
import { parseSource, textOf } from './source.js'

/** A finding of the built-in check, before the tools say which artboard it is on. */
export type BuiltInFinding = Omit<DesignFinding, 'file' | 'artboard'>

const SKIPPED = new Set(['head', 'script', 'style', 'template', 'noscript', 'title'])

const EMOJI = String.raw`(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F)[\p{Emoji_Modifier}\uFE0F\u200D\p{Extended_Pictographic}]*`
const ONLY_EMOJI = new RegExp(`^${EMOJI}$`, 'u')
const LEADING_EMOJI = new RegExp(`^${EMOJI}\\s*(.*)$`, 'su')
/** Elements where a leading emoji stands for an icon (in a sentence it is just text). */
const ICON_HOLDERS = new Set([
  'a',
  'button',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'label',
  'li',
  'summary',
])
/** A reaction ("👍 12") is content, not an icon. */
const REACTION = /^[\d.,+]+\s?[km]?$/i

const PLACEHOLDERS =
  /\b(?:John|Jane) Doe\b|\b[Ll]orem ipsum\b|\bjohn\.?doe@|\bAcme\b|\[(?:Company|Product|Your|Nome|Empresa|Seu|Sua)\b[^\]]{0,40}\]/

const CLICHES =
  /\bunlock the (?:full )?(?:power|potential) of\b|\bsupercharge your\b|\bto the next level\b|\bseamless(?:ly)? (?:experience|integrat\w+)|\brevolutioni[sz]e (?:your|the way)\b|\bpotencialize\b|\brevolucione\b|\b(?:ao|para o) próximo nível\b|\bdesbloqueie o (?:poder|potencial)\b/i

const ownText = (element: Element) =>
  element.children
    .filter(isText)
    .map((node) => node.data)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Red, green, blue (0 to 255) and alpha of a hex, rgb() or hsl() color. */
function parseColor(text: string): [number, number, number, number] | undefined {
  const hex = /#([0-9a-f]{3,8})\b/i.exec(text)?.[1]
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((digit) => digit + digit).join('') : hex
    if (full.length !== 6 && full.length !== 8) return undefined
    const at = (index: number) => Number.parseInt(full.slice(index, index + 2), 16)
    return [at(0), at(2), at(4), full.length === 8 ? at(6) / 255 : 1]
  }
  const call = /\b(rgb|hsl)a?\(([^()]*)\)/i.exec(text)
  if (!call) return undefined
  const parts = (call[2] ?? '').split(/[\s,/]+/).filter(Boolean)
  const numbers = parts.map((part) => Number.parseFloat(part))
  const [a, b, c] = numbers
  if (a === undefined || b === undefined || c === undefined || numbers.some(Number.isNaN)) {
    return undefined
  }
  const alpha =
    numbers[3] === undefined ? 1 : parts[3]?.endsWith('%') ? numbers[3] / 100 : numbers[3]
  if (call[1]?.toLowerCase() === 'rgb') return [a, b, c, alpha]
  const light = c / 100
  const spread = (b / 100) * Math.min(light, 1 - light)
  const channel = (offset: number) => {
    const k = (offset + a / 30) % 12
    return 255 * (light - spread * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
  }
  return [channel(0), channel(8), channel(4), alpha]
}

/** Whether a `box-shadow` value has a wide layer in a saturated color: light the page has not got. */
function isGlow(value: string): boolean {
  return value.split(/,(?![^()]*\))/).some((layer) => {
    if (/\binset\b/i.test(layer)) return false
    const color = parseColor(layer)
    if (!color) return false
    const lengths = layer
      .replace(/#[0-9a-f]+|\b\w+\([^()]*\)/gi, ' ')
      .match(/-?\d*\.?\d+/g)
      ?.map(Number)
    const [red, green, blue, alpha] = color
    const max = Math.max(red, green, blue)
    const saturation = max ? (max - Math.min(red, green, blue)) / max : 0
    return (lengths?.[2] ?? 0) >= 16 && alpha >= 0.2 && saturation >= 0.4
  })
}

const shadowIn = (declarations: string) =>
  /(?:^|[;\s])box-shadow\s*:\s*([^;}]+)/i.exec(declarations)?.[1]

const GLOW = 'Colored glow under a box: use a neutral shadow, or a surface tone, to show elevation'

const quote = (text: string) => `"${text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text}"`

/** What the HTML alone shows, in document order. */
export function checkHtml(html: string): BuiltInFinding[] {
  const doc = parseSource(html)
  const findings: BuiltInFinding[] = []
  const visit = (nodes: readonly ChildNode[]) => {
    for (const element of nodes) {
      if (!isTag(element)) continue
      if (element.name === 'style') {
        const css = textOf(element).replace(/\/\*[\s\S]*?\*\//g, '')
        for (const [, selector = '', declarations = ''] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
          const shadow = shadowIn(declarations)
          if (shadow && isGlow(shadow)) {
            findings.push({
              rule: 'colored-glow',
              severity: 'warning',
              message: GLOW,
              selector: selector.trim(),
            })
          }
        }
      }
      // A <style> in the head still counts; nothing else there is on the page.
      if (element.name === 'head') visit(element.children)
      if (SKIPPED.has(element.name)) continue
      const nodeId = pathOf(doc, element)
      const add = (rule: string, severity: DesignFinding['severity'], message: string) => {
        if (nodeId) findings.push({ rule, severity, message, nodeId })
      }
      const text = ownText(element)
      if (text) {
        const rest = LEADING_EMOJI.exec(text)?.[1]
        if (
          ONLY_EMOJI.test(text) ||
          (rest !== undefined && ICON_HOLDERS.has(element.name) && !REACTION.test(rest))
        ) {
          add(
            'emoji-icon',
            'warning',
            `Emoji used as an icon in ${quote(text)}: it changes per platform and ignores the palette; use one SVG icon family, or no icon`,
          )
        }
        const placeholder = PLACEHOLDERS.exec(text)?.[0]
        if (placeholder) {
          add(
            'placeholder-content',
            'warning',
            `Placeholder content ${quote(placeholder)}: use realistic content for this product`,
          )
        }
        const cliche = CLICHES.exec(text)?.[0]
        if (cliche) {
          add(
            'cliche-copy',
            'info',
            `Stock phrase ${quote(cliche)}: say what the product does, with a verb and its object`,
          )
        }
      }
      const shadow = element.attribs.style ? shadowIn(element.attribs.style) : undefined
      if (shadow && isGlow(shadow)) add('colored-glow', 'warning', GLOW)
      visit(element.children)
    }
  }
  visit(doc.root.children)
  return findings
}

const px = (value: number) => `${Math.round(value * 10) / 10}px`

/** Corners an editor measured as not concentric, as findings. */
export function cornerFindings(corners: readonly LiveCorner[]): BuiltInFinding[] {
  return corners.map(({ path, outer, distance, inner }) => ({
    rule: 'nested-radius',
    severity: 'warning',
    message: `Corner radius ${px(inner)} sits ${px(distance)} inside a ${px(outer)} corner: use ${px(Math.max(0, outer - distance))} (outer radius minus the distance), so both curves share a center`,
    nodeId: path,
  }))
}
