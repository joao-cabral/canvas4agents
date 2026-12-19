// Illustrations of the demo: the orbit rings of Orbit's brand and the wordmarks of its (fictional)
// customers, all inline SVG.

/** Tilted rings around a glowing core, with data points travelling on them. */
export function orbitRings({
  size = 560,
  dark = true,
  id = 'or',
}: {
  size?: number
  dark?: boolean
  id?: string
} = {}): string {
  const c = size / 2
  const ring = dark ? 'rgba(255,255,255,.14)' : 'rgba(21,23,28,.12)'
  const ringStrong = dark ? 'rgba(255,255,255,.28)' : 'rgba(21,23,28,.22)'
  const rings = [
    {
      rx: 0.46,
      ry: 0.17,
      rotate: -18,
      dash: '',
      dots: [
        { t: 0.12, color: '#ff5a1f', r: 7 },
        { t: 0.58, color: '#fff', r: 3 },
      ],
    },
    {
      rx: 0.37,
      ry: 0.27,
      rotate: 24,
      dash: '2 6',
      dots: [
        { t: 0.33, color: '#4fd1c5', r: 5.5 },
        { t: 0.81, color: '#8a96ff', r: 4 },
      ],
    },
    { rx: 0.25, ry: 0.22, rotate: -48, dash: '', dots: [{ t: 0.7, color: '#f5c451', r: 4.5 }] },
  ]
  let svg = `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" fill="none" aria-hidden="true" class="orbit-art">`
  svg += `<defs><radialGradient id="${id}-core" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ff7a45"/><stop offset=".55" stop-color="#ff5a1f"/><stop offset="1" stop-color="#c2410c"/></radialGradient><radialGradient id="${id}-glow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ff5a1f" stop-opacity="${dark ? 0.45 : 0.25}"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></radialGradient></defs>`
  svg += `<circle cx="${c}" cy="${c}" r="${size * 0.3}" fill="url(#${id}-glow)"/>`
  for (const item of rings) {
    const rx = size * item.rx
    const ry = size * item.ry
    svg += `<g transform="rotate(${item.rotate} ${c} ${c})"><ellipse cx="${c}" cy="${c}" rx="${rx}" ry="${ry}" stroke="${item.dash ? ringStrong : ring}" stroke-width="1.2"${item.dash ? ` stroke-dasharray="${item.dash}"` : ''}/>`
    for (const dot of item.dots) {
      const angle = dot.t * Math.PI * 2
      const x = Math.round((c + Math.cos(angle) * rx) * 10) / 10
      const y = Math.round((c + Math.sin(angle) * ry) * 10) / 10
      svg += `<circle cx="${x}" cy="${y}" r="${dot.r * 2.6}" fill="${dot.color}" opacity=".16"/><circle cx="${x}" cy="${y}" r="${dot.r}" fill="${dot.color}"/>`
    }
    svg += '</g>'
  }
  svg += `<circle cx="${c}" cy="${c}" r="${size * 0.075}" fill="url(#${id}-core)"/><circle cx="${c}" cy="${c}" r="${size * 0.075}" stroke="rgba(255,255,255,.35)" stroke-width="1"/>`
  return `${svg}</svg>`
}

const GLYPHS: Record<string, string> = {
  Brightline:
    '<circle cx="12" cy="12" r="4.5" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  Kestrel: '<path d="M2 15l10-11 10 11-10-4z" fill="currentColor"/>',
  Halcyon:
    '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.4" fill="none"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  Copperleaf:
    '<path d="M4 20C4 9 10 4 20 4c0 10-5 16-16 16z" fill="currentColor"/><path d="M4 20L13 11" stroke="#f6f5f1" stroke-width="1.8"/>',
  Parallax: '<path d="M6 3h5L7 21H2zM15 3h5l-4 18h-5z" fill="currentColor"/>',
  Meridian:
    '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.2" fill="none"/><path d="M12 3v18M3.5 9h17M3.5 15h17" stroke="currentColor" stroke-width="2"/>',
  Saltmarsh:
    '<path d="M2 9c2.5-2 5-2 7.5 0s5 2 7.5 0 4-1.6 5-1M2 15c2.5-2 5-2 7.5 0s5 2 7.5 0 4-1.6 5-1" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/>',
}

const WORD_STYLES: Record<string, string> = {
  Brightline: 'font-weight:700;letter-spacing:-.03em',
  Kestrel: 'font-weight:600;letter-spacing:.06em;text-transform:uppercase;font-size:15px',
  Halcyon: 'font-weight:500;letter-spacing:-.02em',
  Copperleaf: 'font-weight:600;font-style:italic;letter-spacing:-.02em',
  Parallax: 'font-weight:700;letter-spacing:-.05em',
  Meridian: 'font-weight:500;letter-spacing:.14em;text-transform:uppercase;font-size:14px',
  Saltmarsh: 'font-weight:600;letter-spacing:-.01em',
}

/** A customer's wordmark: a glyph and the name, set as its own little logo. */
export function wordmark(name: keyof typeof GLYPHS | string): string {
  return `<span class="wordmark"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">${GLYPHS[name] ?? ''}</svg><span style="${WORD_STYLES[name] ?? ''}">${name}</span></span>`
}

export const CUSTOMER_LOGOS = Object.keys(GLYPHS)
