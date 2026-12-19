// Charts of the demo drawn as inline SVG strings: smooth lines and areas with gradients, bars,
// donuts and a funnel. Sized in the px they are shown at, so their labels stay crisp.

let next = 0
/** An id unique in the demo (gradients of several charts share a page). */
const uid = (prefix: string) => `${prefix}${(++next).toString(36)}`

const r1 = (value: number) => Math.round(value * 10) / 10

type Point = readonly [number, number]

/** A smooth path through the points (Catmull-Rom as cubic Béziers), never overshooting the y range. */
export function smoothPath(points: readonly Point[]): string {
  const first = points[0]
  if (!first) return ''
  let d = `M${r1(first[0])} ${r1(first[1])}`
  const ys = points.map((point) => point[1])
  const low = Math.min(...ys)
  const high = Math.max(...ys)
  const clamp = (value: number) => Math.min(high, Math.max(low, value))
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)] as Point
    const p1 = points[i] as Point
    const p2 = points[i + 1] as Point
    const p3 = points[Math.min(points.length - 1, i + 2)] as Point
    const c1x = p1[0] + (p2[0] - p0[0]) / 6
    const c1y = clamp(p1[1] + (p2[1] - p0[1]) / 6)
    const c2x = p2[0] - (p3[0] - p1[0]) / 6
    const c2y = clamp(p2[1] - (p3[1] - p1[1]) / 6)
    d += `C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(p2[0])} ${r1(p2[1])}`
  }
  return d
}

/** A deterministic noise in [-1, 1] for the seed and index. */
export function noise(seed: number, index: number): number {
  const value = Math.sin(seed * 12.9898 + index * 78.233) * 43758.5453
  return (value - Math.floor(value)) * 2 - 1
}

/** A series of `count` values around `base`: a trend, a weekly wave and some smoothed noise. */
export function series(
  seed: number,
  count: number,
  { base = 100, trend = 0, wave = 0, jitter = 0.08 } = {},
): number[] {
  const raw = Array.from({ length: count }, (_, index) => {
    const weekly = Math.sin((index / 7) * Math.PI * 2) * wave
    return (
      base * (1 + trend * (index / Math.max(1, count - 1)) + weekly + noise(seed, index) * jitter)
    )
  })
  return raw.map((_, index) => {
    const window = raw.slice(Math.max(0, index - 1), index + 2)
    return window.reduce((sum, value) => sum + value, 0) / window.length
  })
}

const scale = (values: readonly number[], width: number, height: number, pad = 2, min?: number) => {
  const low = min ?? Math.min(...values)
  const high = Math.max(...values)
  const span = high - low || 1
  return values.map(
    (value, index): Point => [
      (index / Math.max(1, values.length - 1)) * width,
      pad + (1 - (value - low) / span) * (height - pad * 2),
    ],
  )
}

/** A small line with a soft gradient under it, for stat cards and table rows. */
export function sparkline(
  values: readonly number[],
  { color = 'var(--teal)', width = 240, height = 44, fill = true, stroke = 1.5 } = {},
): string {
  const low = Math.min(...values)
  const high = Math.max(...values)
  const points = scale(values, width, height, 3, low - (high - low) * 0.35)
  const line = smoothPath(points)
  const id = uid('s')
  const area = fill
    ? `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${line}L${width} ${height}L0 ${height}Z" fill="url(#${id})"/>`
    : ''
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">${area}<path d="${line}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`
}

export type AreaSeries = {
  values: readonly number[]
  color: string
  /** Draws the area under the line with a gradient. */
  fill?: boolean
  dashed?: boolean
}

/**
 * A line or area chart with a y grid, axis labels and an optional highlighted point (a marker and a
 * tooltip): `width`/`height` are the px it is shown at.
 */
export function areaChart({
  series: lines,
  width,
  height,
  max,
  ticks = 4,
  format = (value: number) => String(value),
  xLabels = [],
  highlight,
  dark = false,
}: {
  series: readonly AreaSeries[]
  width: number
  height: number
  max: number
  ticks?: number
  format?: (value: number) => string
  xLabels?: readonly { index: number; label: string }[]
  highlight?: {
    index: number
    title: string
    rows: readonly { color: string; label: string; value: string }[]
  }
  dark?: boolean
}): string {
  const left = 44
  const bottom = 26
  const top = 10
  const plotW = width - left - 4
  const plotH = height - top - bottom
  const grid = dark ? 'rgba(255,255,255,.07)' : '#ecebe5'
  const axis = dark ? '#6f7686' : '#8b8f99'
  const count = lines[0]?.values.length ?? 0
  const x = (index: number) => left + (index / Math.max(1, count - 1)) * plotW
  const y = (value: number) => top + (1 - value / max) * plotH
  let svg = `<svg class="chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Chart">`
  const defs: string[] = []
  for (let i = 0; i <= ticks; i++) {
    const value = (max / ticks) * i
    const at = r1(y(value))
    svg += `<line x1="${left}" x2="${width}" y1="${at}" y2="${at}" stroke="${grid}" stroke-width="1"${i === 0 ? '' : ' stroke-dasharray="2 4"'}/>`
    svg += `<text x="${left - 10}" y="${at + 3.5}" text-anchor="end" class="axis" fill="${axis}">${format(value)}</text>`
  }
  for (const { index, label } of xLabels) {
    const anchor = index === 0 ? 'start' : index === count - 1 ? 'end' : 'middle'
    svg += `<text x="${r1(x(index))}" y="${height - 6}" text-anchor="${anchor}" class="axis" fill="${axis}">${label}</text>`
  }
  for (const line of [...lines].reverse()) {
    const points = line.values.map((value, index): Point => [x(index), y(value)])
    const d = smoothPath(points)
    if (line.fill) {
      const id = uid('a')
      defs.push(
        `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${line.color}" stop-opacity="${dark ? 0.35 : 0.24}"/><stop offset=".75" stop-color="${line.color}" stop-opacity="0.03"/><stop offset="1" stop-color="${line.color}" stop-opacity="0"/></linearGradient>`,
      )
      svg += `<path d="${d}L${r1(x(count - 1))} ${r1(y(0))}L${left} ${r1(y(0))}Z" fill="url(#${id})"/>`
    }
    svg += `<path d="${d}" fill="none" stroke="${line.color}" stroke-width="${line.dashed ? 1.5 : 2}" stroke-linecap="round" stroke-linejoin="round"${line.dashed ? ' stroke-dasharray="4 5"' : ''}/>`
  }
  if (highlight) {
    const main = lines[0]
    const value = main?.values[highlight.index] ?? 0
    const hx = r1(x(highlight.index))
    const hy = r1(y(value))
    svg += `<line x1="${hx}" x2="${hx}" y1="${top}" y2="${r1(y(0))}" stroke="${dark ? 'rgba(255,255,255,.25)' : '#c9c6bc'}" stroke-dasharray="3 3"/>`
    svg += `<circle cx="${hx}" cy="${hy}" r="9" fill="${main?.color}" opacity=".16"/><circle cx="${hx}" cy="${hy}" r="4.5" fill="${dark ? '#0f1218' : '#fff'}" stroke="${main?.color}" stroke-width="2"/>`
    const boxW = 176
    const boxH = 30 + highlight.rows.length * 20
    const flip = hx + 16 + boxW > width
    const bx = r1(flip ? hx - 16 - boxW : hx + 16)
    const by = r1(Math.max(top, Math.min(hy - boxH / 2, height - bottom - boxH)))
    svg += `<g class="tip"><rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="10" fill="#15171c"/>`
    svg += `<text x="${bx + 14}" y="${by + 21}" class="tip-title">${highlight.title}</text>`
    highlight.rows.forEach((row, index) => {
      const ry = by + 42 + index * 20
      svg += `<rect x="${bx + 14}" y="${ry - 8}" width="8" height="8" rx="2" fill="${row.color}"/>`
      svg += `<text x="${bx + 28}" y="${ry}" class="tip-label">${row.label}</text>`
      svg += `<text x="${bx + boxW - 14}" y="${ry}" text-anchor="end" class="tip-value">${row.value}</text>`
    })
    svg += '</g>'
  }
  return `${svg.replace('aria-label="Chart">', `aria-label="Chart"><defs>${defs.join('')}</defs>`)}</svg>`
}

/** Vertical bars with labels under them; `highlight` paints one bar in the accent color. */
export function barChart({
  values,
  labels,
  width,
  height,
  color = 'var(--indigo)',
  muted = '#dcdaf3',
  highlight,
  max,
  valueLabels = false,
  format = (value: number) => String(value),
}: {
  values: readonly number[]
  labels: readonly string[]
  width: number
  height: number
  color?: string
  muted?: string
  highlight?: number
  max?: number
  valueLabels?: boolean
  format?: (value: number) => string
}): string {
  const bottom = 22
  const top = valueLabels ? 18 : 4
  const plotH = height - bottom - top
  const top2 = max ?? Math.max(...values)
  const slot = width / values.length
  const barW = Math.min(36, slot * 0.56)
  let svg = `<svg class="chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Bar chart">`
  svg += `<line x1="0" x2="${width}" y1="${top + plotH + 0.5}" y2="${top + plotH + 0.5}" stroke="#e3e1da"/>`
  values.forEach((value, index) => {
    const h = Math.max(3, (value / top2) * plotH)
    const bx = r1(index * slot + (slot - barW) / 2)
    const by = r1(top + plotH - h)
    const fill = highlight === undefined || highlight === index ? color : muted
    svg += `<path d="M${bx} ${r1(top + plotH)}V${r1(by + 4)}Q${bx} ${by} ${r1(bx + 4)} ${by}H${r1(bx + barW - 4)}Q${r1(bx + barW)} ${by} ${r1(bx + barW)} ${r1(by + 4)}V${r1(top + plotH)}Z" fill="${fill}"/>`
    if (valueLabels) {
      svg += `<text x="${r1(bx + barW / 2)}" y="${r1(by - 6)}" text-anchor="middle" class="axis${highlight === index ? ' strong' : ''}">${format(value)}</text>`
    }
    svg += `<text x="${r1(index * slot + slot / 2)}" y="${height - 5}" text-anchor="middle" class="axis">${labels[index] ?? ''}</text>`
  })
  return `${svg}</svg>`
}

/** A donut of segments with a value and a caption in the middle. */
export function donut({
  segments,
  size = 168,
  thickness = 18,
  value,
  caption,
}: {
  segments: readonly { value: number; color: string }[]
  size?: number
  thickness?: number
  value: string
  caption: string
}): string {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0)
  const radius = (size - thickness) / 2
  const circumference = 2 * Math.PI * radius
  const gap = 3
  let offset = 0
  let arcs = ''
  for (const segment of segments) {
    const length = (segment.value / total) * circumference
    arcs += `<circle cx="${size / 2}" cy="${size / 2}" r="${r1(radius)}" fill="none" stroke="${segment.color}" stroke-width="${thickness}" stroke-dasharray="${r1(Math.max(0, length - gap))} ${r1(circumference)}" stroke-dashoffset="${r1(-offset)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`
    offset += length
  }
  return `<svg class="chart donut" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${caption}">${arcs}<text x="50%" y="${size / 2 - 2}" text-anchor="middle" class="donut-value">${value}</text><text x="50%" y="${size / 2 + 17}" text-anchor="middle" class="axis">${caption}</text></svg>`
}

/**
 * A funnel: one column per step, bars that shrink with the step's value and a shaded band carrying
 * the flow to the next step.
 */
export function funnelChart({
  steps,
  width,
  height,
  color = 'var(--signal)',
}: {
  steps: readonly { label: string; value: number }[]
  width: number
  height: number
  color?: string
}): string {
  const first = steps[0]?.value ?? 1
  const slot = width / steps.length
  const barW = slot - 26
  const top = 4
  const plotH = height - top
  const id = uid('f')
  let svg = `<svg class="chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Funnel"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${color}" stop-opacity=".2"/><stop offset="1" stop-color="${color}" stop-opacity=".07"/></linearGradient></defs>`
  steps.forEach((step, index) => {
    const h = Math.max(4, Math.sqrt(step.value / first) * plotH)
    const bx = r1(index * slot)
    const by = r1(top + plotH - h)
    svg += `<rect x="${bx}" y="${top}" width="${r1(barW)}" height="${plotH}" rx="6" fill="#f1efe9"/>`
    svg += `<rect x="${bx}" y="${by}" width="${r1(barW)}" height="${r1(h)}" rx="6" fill="${color}" opacity="${r1(1 - index * 0.14)}"/>`
    const nextStep = steps[index + 1]
    if (nextStep) {
      const nh = Math.max(4, Math.sqrt(nextStep.value / first) * plotH)
      const nx = r1((index + 1) * slot)
      svg += `<path d="M${r1(bx + barW)} ${by}L${nx} ${r1(top + plotH - nh)}V${top + plotH}H${r1(bx + barW)}Z" fill="url(#${id})"/>`
    }
  })
  return `${svg}</svg>`
}
