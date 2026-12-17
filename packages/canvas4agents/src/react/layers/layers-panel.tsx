import { type DragEvent, useEffect, useState } from 'react'
import type { ArtboardDropPosition, ArtboardTreeNode } from '../../protocol.js'
import type { CanvasCopy } from '../i18n/index.js'
import { ChevronRightIcon, EyeIcon, EyeOffIcon } from '../icons.js'
import { layerName } from './layer-names.js'

/** Levels open when the tree arrives: page → sections → what is in them. */
const OPEN_DEPTH = 2

/** Tags that take no blocks inside (text, media, fields): a drop on them goes before/after. */
const LEAF_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'span',
  'a',
  'button',
  'img',
  'video',
  'audio',
  'iframe',
  'svg',
  'canvas',
  'input',
  'textarea',
  'select',
  'label',
  'strong',
  'em',
  'b',
  'i',
  'small',
  'br',
  'hr',
])

function contains(node: ArtboardTreeNode, nodeId: string): boolean {
  return node.nodeId === nodeId || node.children.some((child) => contains(child, nodeId))
}

function find(node: ArtboardTreeNode, nodeId: string): ArtboardTreeNode | undefined {
  if (node.nodeId === nodeId) return node
  for (const child of node.children) {
    const found = find(child, nodeId)
    if (found) return found
  }
  return undefined
}

/** Position from the pointer height in the row: top quarter before, bottom after, middle inside. */
function dropPosition(event: DragEvent<HTMLElement>, node: ArtboardTreeNode): ArtboardDropPosition {
  if (node.tag === 'body') return 'inside'
  const rect = event.currentTarget.getBoundingClientRect()
  const ratio = (event.clientY - rect.top) / (rect.height || 1)
  if (!LEAF_TAGS.has(node.tag) && ratio > 0.25 && ratio < 0.75) return 'inside'
  return ratio < 0.5 ? 'before' : 'after'
}

export type LayersPanelProps = {
  copy: CanvasCopy
  /** Layer tree of the artboard (the editor's `trees[artboardId]`). */
  tree?: ArtboardTreeNode | null
  artboardName?: string
  selectedId?: string
  /** Ancestors of the selection (node ids): their rows open to show it. */
  selectedPath?: readonly string[]
  editable?: boolean
  onSelect: (nodeId: string) => void
  onHighlight?: (nodeId: string | undefined) => void
  onToggleHidden?: (nodeId: string, hidden: boolean) => void
  /** Dragging a row elsewhere: a `move` command. Absent = rows do not drag. */
  onMove?: (nodeId: string, targetId: string, position: ArtboardDropPosition) => void
}

/**
 * Layer tree of an artboard: semantic names, a click selects on the artboard, hover highlights
 * it, the eye hides, and dragging a row moves the element (before, after or inside another).
 * Node ids come from the bridge in document order, so the same HTML reloaded keeps what was open.
 */
export function LayersPanel({
  copy,
  tree,
  artboardName,
  selectedId,
  selectedPath = [],
  editable = true,
  onSelect,
  onHighlight,
  onToggleHidden,
  onMove,
}: LayersPanelProps) {
  const [dragId, setDragId] = useState<string>()
  const [dropAt, setDropAt] = useState<{ nodeId: string; position: ArtboardDropPosition }>()
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [closed, setClosed] = useState<Set<string>>(() => new Set())
  const pathKey = selectedPath.join(',')
  // A selection made on the artboard opens its ancestors in the tree.
  useEffect(() => {
    const path = pathKey ? pathKey.split(',') : []
    if (!path.length) return
    setOpen((current) =>
      path.every((id) => current.has(id)) ? current : new Set([...current, ...path]),
    )
    setClosed((current) => {
      if (!path.some((id) => current.has(id))) return current
      const next = new Set(current)
      for (const id of path) next.delete(id)
      return next
    })
  }, [pathKey])

  const isOpen = (node: ArtboardTreeNode, depth: number) =>
    !closed.has(node.nodeId) && (depth < OPEN_DEPTH || open.has(node.nodeId))
  const toggle = (node: ArtboardTreeNode, depth: number) => {
    const opened = isOpen(node, depth)
    setClosed((current) => {
      const next = new Set(current)
      if (opened) next.add(node.nodeId)
      else next.delete(node.nodeId)
      return next
    })
    if (!opened) setOpen((current) => new Set(current).add(node.nodeId))
  }
  const canMove = Boolean(onMove) && editable

  function renderNode(node: ArtboardTreeNode, depth: number) {
    const expanded = node.children.length ? isOpen(node, depth) : undefined
    const selected = node.nodeId === selectedId
    const name = layerName(node, copy.layer)
    const dragging = dragId && tree ? find(tree, dragId) : undefined
    const canDrop = Boolean(canMove && dragging && !contains(dragging, node.nodeId))
    const indicator = dropAt?.nodeId === node.nodeId ? dropAt.position : undefined
    return (
      <li key={node.nodeId}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: hover only mirrors the highlight on the artboard and dragging is a mouse shortcut; with the keyboard the row answers to focus on its button. */}
        <div
          className="c4a-layer"
          data-drop={indicator}
          data-dragging={dragId === node.nodeId || undefined}
          data-hidden={node.hidden || undefined}
          data-selected={selected || undefined}
          draggable={canMove && node.tag !== 'body'}
          onDragEnd={() => {
            setDragId(undefined)
            setDropAt(undefined)
          }}
          onDragLeave={() =>
            setDropAt((current) => (current?.nodeId === node.nodeId ? undefined : current))
          }
          onDragOver={(event) => {
            if (!canDrop) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            const position = dropPosition(event, node)
            setDropAt((current) =>
              current?.nodeId === node.nodeId && current.position === position
                ? current
                : { nodeId: node.nodeId, position },
            )
          }}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', name)
            setDragId(node.nodeId)
          }}
          onDrop={(event) => {
            event.preventDefault()
            const from = dragId
            setDragId(undefined)
            setDropAt(undefined)
            if (from && canDrop) onMove?.(from, node.nodeId, dropPosition(event, node))
          }}
          onMouseEnter={() => onHighlight?.(node.nodeId)}
          onMouseLeave={() => onHighlight?.(undefined)}
          style={{ paddingLeft: 4 + depth * 10 }}
        >
          {indicator === 'before' || indicator === 'after' ? (
            <span
              aria-hidden
              className={`c4a-layer-line c4a-layer-line-${indicator}`}
              style={{ left: 4 + depth * 10 }}
            />
          ) : null}
          {node.children.length ? (
            <button
              aria-expanded={expanded}
              aria-label={expanded ? copy.collapse : copy.expand}
              className="c4a-layer-toggle"
              onClick={() => toggle(node, depth)}
              type="button"
            >
              <ChevronRightIcon size={12} />
            </button>
          ) : (
            <span className="c4a-layer-toggle" />
          )}
          <button
            aria-current={selected || undefined}
            className="c4a-layer-name"
            onBlur={() => onHighlight?.(undefined)}
            onClick={() => onSelect(node.nodeId)}
            onFocus={() => onHighlight?.(node.nodeId)}
            type="button"
          >
            <span>{name}</span>
            {node.text ? <span className="c4a-muted">{node.text}</span> : null}
          </button>
          {editable && onToggleHidden && node.tag !== 'body' ? (
            <button
              aria-label={node.hidden ? copy.show : copy.hide}
              className="c4a-layer-eye"
              onClick={() => onToggleHidden(node.nodeId, !node.hidden)}
              title={node.hidden ? copy.show : copy.hide}
              type="button"
            >
              {node.hidden ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
            </button>
          ) : null}
        </div>
        {expanded && node.children.length ? (
          <ul>{node.children.map((child) => renderNode(child, depth + 1))}</ul>
        ) : null}
      </li>
    )
  }

  return (
    <section aria-label={copy.layers} className="c4a-layers">
      <div className="c4a-layers-header">
        <p>{copy.layers}</p>
        {artboardName ? <p className="c4a-muted c4a-truncate">{artboardName}</p> : null}
      </div>
      <div className="c4a-layers-body">
        {tree ? (
          <ul aria-label={copy.layers}>{renderNode(tree, 0)}</ul>
        ) : (
          <p className="c4a-muted c4a-pad">{copy.layersEmpty}</p>
        )}
      </div>
    </section>
  )
}
