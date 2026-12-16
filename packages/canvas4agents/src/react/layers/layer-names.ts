import type { ArtboardMarker } from '../../protocol.js'
import type { CanvasCopy } from '../i18n/index.js'

type LayerCopy = CanvasCopy['layer']

/** Contract markers (`data-<prefix>-section`, `data-<prefix>-cta`) that name the block. */
function markerName(marker: ArtboardMarker, t: LayerCopy): string | undefined {
  switch (marker.name) {
    case 'section':
      return marker.value ? `${t.section} · ${marker.value}` : t.section
    case 'cta':
      return marker.value ? `${t.button} · ${marker.value}` : t.button
    default:
      return undefined
  }
}

/**
 * Layer name as a design tool shows it: the element's role (Section, Heading, Button) and the
 * contract marker when there is one. The raw tag only shows when nothing says more than it.
 */
export function layerName(
  node: { tag: string; id: string; marker: ArtboardMarker | null },
  t: LayerCopy,
): string {
  const fromMarker = node.marker ? markerName(node.marker, t) : undefined
  if (fromMarker) return fromMarker
  switch (node.tag) {
    case 'body':
      return t.page
    case 'section':
      return node.id ? `${t.section} #${node.id}` : t.section
    case 'header':
      return t.header
    case 'footer':
      return t.footer
    case 'nav':
      return t.nav
    case 'main':
      return t.main
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6':
      return `${t.heading} ${node.tag.slice(1)}`
    case 'p':
    case 'span':
    case 'small':
    case 'strong':
    case 'em':
    case 'blockquote':
      return t.text
    case 'a':
      return t.link
    case 'button':
      return t.button
    case 'img':
    case 'picture':
    case 'svg':
      return t.image
    case 'video':
    case 'iframe':
      return t.video
    case 'form':
      return t.form
    case 'input':
    case 'textarea':
    case 'select':
      return t.field
    case 'ul':
    case 'ol':
      return t.list
    case 'li':
      return t.item
    case 'div':
    case 'article':
    case 'aside':
      return node.id ? `${t.group} #${node.id}` : t.group
    default:
      return `<${node.tag}>`
  }
}

/**
 * Name of an element as its outline label shows it: the label of its component kind when the app
 * gives one (`kindLabels`), else the layer name.
 */
export function elementLabel(
  node: { tag: string; id: string; marker: ArtboardMarker | null; kind?: string },
  t: LayerCopy,
  kindLabels?: Readonly<Record<string, string>>,
): string {
  const kind = node.kind && kindLabels && Object.hasOwn(kindLabels, node.kind)
  return kind && node.kind ? (kindLabels[node.kind] ?? layerName(node, t)) : layerName(node, t)
}
