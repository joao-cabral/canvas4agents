import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useCallback,
  useEffect,
  useState,
} from 'react'
import {
  type ArtboardNode,
  type ArtboardStyleScope,
  type ArtboardTextStyle,
  artboardAttributes,
} from '../../protocol.js'
import type { CanvasCopy } from '../i18n/index.js'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  CommentIcon,
  CopyIcon,
  CornerUpIcon,
  GripIcon,
  ImageIcon,
  LinkIcon,
  LockIcon,
  MoreIcon,
  SlidersIcon,
  SparkIcon,
  TextCenterIcon,
  TextJustifyIcon,
  TextLeftIcon,
  TextRightIcon,
  TrashIcon,
  UnlockIcon,
} from '../icons.js'
import { ColorField, IconToggle, SelectField, ValueField } from '../inspector/controls.js'
import {
  boxSides,
  CORNERS,
  type DeclarationChanges,
  declaredValue,
  radiusChanges,
  radiusCorners,
  SIDES,
  type Side,
} from '../inspector/css-values.js'
import { ImageSourceField, LinkDestination } from '../inspector/media-fields.js'
import { MenuItem, MenuSeparator, Popover, usePopover } from '../popover.js'
import type { ArtboardCommands } from '../types.js'

export type BubbleKind = 'action' | 'text' | 'image' | 'container'

/** What the bubble shows for the element: button/link, text, image or the rest. */
export function bubbleKind(
  node: Pick<ArtboardNode, 'tag' | 'marker' | 'attributes' | 'editableText'>,
): BubbleKind {
  if (node.tag === 'img') return 'image'
  if (
    node.tag === 'a' ||
    node.tag === 'button' ||
    node.marker?.name === 'cta' ||
    node.attributes.role === 'button'
  ) {
    return 'action'
  }
  if (node.editableText) return 'text'
  return 'container'
}

const BORDER_STYLES = ['none', 'solid', 'dashed', 'dotted'] as const
type BorderStyle = (typeof BORDER_STYLES)[number]

export type SelectionBubbleProps = {
  copy: CanvasCopy
  node: ArtboardNode
  commands: ArtboardCommands
  scope: ArtboardStyleScope
  editable: boolean
  /** Changes when the HTML changes: reads the page's variables and text styles again. */
  revision: string
  onDragStart?: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onComment?: () => void
  onAskAssistant?: () => void
  onOpenProperties?: () => void
  /** A just-inserted image: the "Replace image" popover opens right away. */
  openImage?: boolean
  /** Prefix of the bridge attributes (the lock is `data-<prefix>-locked`). Default `c4a`. */
  attributePrefix?: string
  /**
   * Host actions after the bubble's own buttons, before ⋯ (a "Chat" button, for example). Use
   * `className="c4a-bubble-button"` on buttons to match.
   */
  actions?: ReactNode
  /**
   * Host entries of the ⋯ menu, after the bubble's own (before "Ask…" and Delete). An entry with
   * `submenu` replaces the menu's content with it (and a Back row); call `close` after acting.
   */
  menuItems?: readonly BubbleMenuItem[]
}

/** A host entry of the bubble's ⋯ menu: an action, or a submenu (such as Export's formats). */
export type BubbleMenuItem = {
  label: string
  icon?: ReactNode
  run?: () => void
  submenu?: (close: () => void) => ReactNode
}

/**
 * Toolbar of the selected element: floats above it with the most used settings for its kind
 * (link, text style, colors, alignment, border, radius, spacing, lock, comment, ⋯). Every change is
 * ONE bridge command, so it is one undo step. Locked, only unlock, comment and ⋯ remain.
 */
export function SelectionBubble({
  copy,
  node,
  commands,
  scope,
  editable,
  revision,
  onDragStart,
  onComment,
  onAskAssistant,
  onOpenProperties,
  openImage,
  attributePrefix,
  actions,
  menuItems,
}: SelectionBubbleProps) {
  const t = copy.bubble
  const kind = bubbleKind(node)
  const [variables, setVariables] = useState<Record<string, string>>({})
  const [textStyles, setTextStyles] = useState<ArtboardTextStyle[]>([])
  useEffect(() => {
    void revision
    let alive = true
    void commands.getRootVariables().then((next) => alive && setVariables(next))
    void commands.textStyles().then((next) => alive && setTextStyles(next))
    return () => {
      alive = false
    }
  }, [commands, revision])

  const apply = (changes: DeclarationChanges) =>
    void commands.applyStyle(node.nodeId, changes, { scope })
  const preview = (changes: DeclarationChanges) =>
    void commands.applyStyle(node.nodeId, changes, { scope, preview: true })
  const value = (property: string) => declaredValue(node, property, scope)
  const lockAttribute = artboardAttributes(attributePrefix).locked
  const locked = node.locked
  const ownLock = lockAttribute in node.attributes
  const styled = editable && !locked
  const parent = node.ancestors.at(-1)
  const colorCopy = {
    variables: copy.inspector.colorVariables,
    noVariables: copy.inspector.noColorVariables,
  }

  const colorButton = (property: 'color' | 'background-color', label: string) => (
    <BubblePopover
      label={label}
      trigger={
        <span
          className="c4a-swatch-dot"
          style={{ boxShadow: `inset 0 0 0 20px ${resolveColor(value(property), variables)}` }}
        />
      }
    >
      <ColorField
        copy={colorCopy}
        onCommit={(next) => apply({ [property]: next })}
        onPreview={(next) => preview({ [property]: next })}
        title={label}
        value={value(property)}
        variables={variables}
      />
    </BubblePopover>
  )

  const align = value('text-align')
  const alignIcon =
    align === 'center' ? (
      <TextCenterIcon />
    ) : align === 'right' || align === 'end' ? (
      <TextRightIcon />
    ) : align === 'justify' ? (
      <TextJustifyIcon />
    ) : (
      <TextLeftIcon />
    )

  return (
    <div
      aria-label={copy.elementBar}
      className="c4a-bubble"
      data-kind={kind}
      // The bubble sits over the iframe: its clicks must not reach the canvas (clearing selection).
      onPointerDown={(event) => event.stopPropagation()}
      role="toolbar"
    >
      {onDragStart && !locked ? (
        <BubbleButton grip label={copy.elementMove} onPointerDown={onDragStart}>
          <GripIcon />
        </BubbleButton>
      ) : null}
      {styled ? (
        <>
          {kind === 'action' ? (
            <BubblePopover label={t.link} trigger={<LinkIcon />}>
              <LinkDestination
                commands={commands}
                node={node}
                pickLabel={copy.inspector.linkPick}
                placeholder={t.linkPlaceholder}
                title={copy.inspector.linkHref}
              />
              <label className="c4a-check">
                <input
                  checked={node.attributes.target === '_blank'}
                  onChange={(event) =>
                    void commands.setAttribute(
                      node.nodeId,
                      'target',
                      event.target.checked ? '_blank' : null,
                    )
                  }
                  type="checkbox"
                />
                {copy.inspector.linkNewTab}
              </label>
            </BubblePopover>
          ) : null}
          {kind === 'image' ? (
            <BubblePopover defaultOpen={openImage} label={t.replaceImage} trigger={<ImageIcon />}>
              <ImageSourceField
                libraryLabel={copy.inspector.imageLibrary}
                onChange={(src) => void commands.setAttribute(node.nodeId, 'src', src)}
                title={copy.inspector.imageUrl}
                uploadLabel={copy.inspector.imageUpload}
                value={node.attributes.src ?? ''}
              />
            </BubblePopover>
          ) : null}
          {kind === 'action' || kind === 'text' ? (
            <TextStyleMenu copy={copy} node={node} onApply={apply} styles={textStyles} />
          ) : null}
          {kind === 'action' || kind === 'text' ? colorButton('color', t.textColor) : null}
          {kind === 'text' ? (
            <BubblePopover label={t.align} trigger={alignIcon}>
              <div className="c4a-row">
                {(
                  [
                    ['left', <TextLeftIcon key="l" />, copy.inspector.textLeft],
                    ['center', <TextCenterIcon key="c" />, copy.inspector.textCenter],
                    ['right', <TextRightIcon key="r" />, copy.inspector.textRight],
                    ['justify', <TextJustifyIcon key="j" />, copy.inspector.textJustify],
                  ] as const
                ).map(([option, icon, label]) => (
                  <IconToggle
                    key={option}
                    label={label}
                    onClick={() => apply({ 'text-align': option })}
                    pressed={align === option || (option === 'left' && align === 'start')}
                  >
                    {icon}
                  </IconToggle>
                ))}
              </div>
            </BubblePopover>
          ) : null}
          {kind === 'action' || kind === 'container'
            ? colorButton('background-color', t.background)
            : null}
          {kind === 'action' || kind === 'container' ? (
            <BubblePopover label={t.border} trigger={<span className="c4a-glyph-border" />}>
              <BorderControls
                copy={copy}
                node={node}
                onApply={apply}
                scope={scope}
                variables={variables}
              />
            </BubblePopover>
          ) : null}
          {kind !== 'text' ? (
            <BubblePopover label={t.radius} trigger={<span className="c4a-glyph-radius" />}>
              <RadiusControls copy={copy} node={node} onApply={apply} scope={scope} />
            </BubblePopover>
          ) : null}
          {kind === 'action' || kind === 'container' ? (
            <BubblePopover label={t.spacing} trigger={<span className="c4a-glyph-spacing" />}>
              <BoxAxes box="padding" copy={copy} node={node} onApply={apply} scope={scope} />
              <BoxAxes box="margin" copy={copy} node={node} onApply={apply} scope={scope} />
            </BubblePopover>
          ) : null}
        </>
      ) : null}
      {editable && (kind === 'action' || kind === 'container' || locked) ? (
        <BubbleButton
          // Unlock only where the lock is; a child of a locked block shows the lock with no action.
          disabled={locked && !ownLock}
          label={locked ? (ownLock ? t.unlock : t.lockedByParent) : t.lock}
          onClick={() => void commands.setAttribute(node.nodeId, lockAttribute, locked ? null : '')}
          pressed={locked}
        >
          {locked ? <LockIcon /> : <UnlockIcon />}
        </BubbleButton>
      ) : null}
      {onComment ? (
        <BubbleButton label={t.comment} onClick={onComment}>
          <CommentIcon />
        </BubbleButton>
      ) : null}
      {actions ? (
        <>
          <span aria-hidden="true" className="c4a-bubble-separator" />
          {actions}
        </>
      ) : null}
      <MoreMenu
        copy={copy}
        items={[
          onOpenProperties
            ? { label: t.openProperties, icon: <SlidersIcon />, run: onOpenProperties }
            : null,
          parent?.nodeId && node.tag !== 'body'
            ? {
                label: t.selectParent,
                icon: <CornerUpIcon />,
                run: () => parent.nodeId && void commands.select(parent.nodeId),
              }
            : null,
          ...(styled && node.tag !== 'body'
            ? [
                {
                  label: t.duplicate,
                  icon: <CopyIcon />,
                  run: () => void commands.duplicate(node.nodeId),
                },
                {
                  label: t.moveUp,
                  icon: <ArrowUpIcon />,
                  run: () => void commands.move(node.nodeId, { direction: 'up' }),
                },
                {
                  label: t.moveDown,
                  icon: <ArrowDownIcon />,
                  run: () => void commands.move(node.nodeId, { direction: 'down' }),
                },
              ]
            : []),
          ...(menuItems ?? []),
          onAskAssistant
            ? { label: t.askAssistant, icon: <SparkIcon />, run: onAskAssistant }
            : null,
          ...(styled && node.tag !== 'body'
            ? [
                'separator' as const,
                {
                  label: t.remove,
                  icon: <TrashIcon />,
                  danger: true,
                  run: () => void commands.remove(node.nodeId),
                },
              ]
            : []),
        ]}
      />
    </div>
  )
}

/** The color a swatch paints: `var(--x)` resolved through the `:root` variables. */
function resolveColor(value: string, variables: Record<string, string>) {
  const variable = /^var\((--[\w-]+)\)$/.exec(value.trim())?.[1]
  return (variable ? variables[variable] : value) || 'transparent'
}

function BubbleButton({
  label,
  pressed,
  grip,
  children,
  anchor,
  ...rest
}: {
  label: string
  pressed?: boolean
  grip?: boolean
  children: ReactNode
  anchor?: Ref<HTMLButtonElement>
  onClick?: () => void
  onPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void
  disabled?: boolean
  'aria-expanded'?: boolean
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={pressed}
      className={`c4a-bubble-button${grip ? ' c4a-grip' : ''}`}
      ref={anchor}
      title={label}
      type="button"
      {...rest}
    >
      {children}
    </button>
  )
}

function BubblePopover({
  label,
  trigger,
  defaultOpen,
  children,
}: {
  label: string
  trigger: ReactNode
  defaultOpen?: boolean
  children: ReactNode
}) {
  const popover = usePopover()
  const { setOpen } = popover
  useEffect(() => {
    if (defaultOpen) setOpen(true)
  }, [defaultOpen, setOpen])
  return (
    <>
      <BubbleButton
        anchor={popover.anchor}
        aria-expanded={popover.open}
        label={label}
        onClick={() => popover.setOpen(!popover.open)}
      >
        {trigger}
      </BubbleButton>
      <Popover
        anchor={popover.anchor}
        className="c4a-bubble-popover"
        label={label}
        onOpenChange={popover.setOpen}
        open={popover.open}
      >
        {/* Fields live in the app (outside the iframe): their keys must not become shortcuts. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: only stops key propagation. */}
        <div className="c4a-stack" onKeyDown={(event) => event.stopPropagation()}>
          <p className="c4a-popover-title">{label}</p>
          {children}
        </div>
      </Popover>
    </>
  )
}

type MoreItem = {
  label: string
  icon?: ReactNode
  run?: () => void
  submenu?: (close: () => void) => ReactNode
  danger?: boolean
}

function MoreMenu({
  copy,
  items,
}: {
  copy: CanvasCopy
  items: readonly (MoreItem | 'separator' | null)[]
}) {
  const menu = usePopover()
  const setMenuOpen = menu.setOpen
  // The submenu shown in place of the items (its entry's label), until the menu closes or Back.
  const [inside, setInside] = useState<string>()
  const setOpen = useCallback(
    (open: boolean) => {
      setMenuOpen(open)
      if (!open) setInside(undefined)
    },
    [setMenuOpen],
  )
  const close = () => setOpen(false)
  const submenu = inside
    ? items.find((item) => item && item !== 'separator' && item.label === inside)
    : undefined
  return (
    <>
      <BubbleButton
        anchor={menu.anchor}
        aria-expanded={menu.open}
        label={copy.bubble.more}
        onClick={() => setOpen(!menu.open)}
      >
        <MoreIcon />
      </BubbleButton>
      <Popover
        align="end"
        anchor={menu.anchor}
        label={copy.bubble.more}
        onOpenChange={setOpen}
        open={menu.open}
        role="menu"
      >
        {submenu && submenu !== 'separator' && submenu.submenu ? (
          <>
            <MenuItem icon={<ChevronLeftIcon />} onSelect={() => setInside(undefined)}>
              {submenu.label}
            </MenuItem>
            <MenuSeparator />
            {submenu.submenu(close)}
          </>
        ) : (
          items.map((item, index) =>
            item === 'separator' ? (
              // biome-ignore lint/suspicious/noArrayIndexKey: separators have no identity.
              <MenuSeparator key={`separator-${index}`} />
            ) : item ? (
              <MenuItem
                danger={item.danger}
                icon={item.icon}
                key={item.label}
                onSelect={() => {
                  if (item.submenu) {
                    setInside(item.label)
                    return
                  }
                  setOpen(false)
                  item.run?.()
                }}
              >
                {item.submenu ? `${item.label}…` : item.label}
              </MenuItem>
            ) : null,
          )
        )}
      </Popover>
    </>
  )
}

/** Label + control rows of the popovers, with a wider label than the panel's. */
function BubbleRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="c4a-field-row c4a-field-row-wide">
      <span className="c4a-field-label" title={label}>
        {label}
      </span>
      <div className="c4a-field-controls">{children}</div>
    </div>
  )
}

function px(value: string) {
  const amount = Number.parseFloat(value)
  return Number.isFinite(amount) ? amount : 0
}

/** "Heading 2 · 32": the style name and its size in px. */
function textStyleLabel(copy: CanvasCopy, style: ArtboardTextStyle) {
  return `${copy.bubble.textStyles[style.id]} · ${Math.round(px(style.declarations['font-size'] ?? ''))}`
}

function TextStyleMenu({
  copy,
  node,
  styles,
  onApply,
}: {
  copy: CanvasCopy
  node: ArtboardNode
  styles: ArtboardTextStyle[]
  onApply: (changes: DeclarationChanges) => void
}) {
  const menu = usePopover()
  const size = Math.round(px(node.styles['font-size'] ?? ''))
  const same = styles.filter(
    (style) =>
      Math.round(px(style.declarations['font-size'] ?? '')) === size &&
      style.declarations['font-weight'] === node.styles['font-weight'] &&
      style.declarations['font-family'] === node.styles['font-family'],
  )
  // The same font and size in two styles (a large button like the heading) is a tie: the
  // element's own type wins. A button is never "Heading 1": it matches Button or is custom.
  const own = bubbleKind(node) === 'action' ? 'cta' : node.tag
  const current =
    same.find((style) => style.id === own) ??
    (own === 'cta' ? undefined : same.find((style) => style.id !== 'cta'))
  const label = current ? textStyleLabel(copy, current) : `${copy.bubble.textStyleCustom} · ${size}`
  return (
    <>
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        aria-label={copy.bubble.textStyle}
        className="c4a-bubble-button c4a-bubble-text-style"
        onClick={() => menu.setOpen(!menu.open)}
        ref={menu.anchor}
        title={copy.bubble.textStyle}
        type="button"
      >
        <span className="c4a-truncate">{label}</span>
        <ChevronDownIcon size={12} />
      </button>
      <Popover
        anchor={menu.anchor}
        label={copy.bubble.textStyle}
        onOpenChange={menu.setOpen}
        open={menu.open}
        role="menu"
      >
        {styles.length ? (
          styles.map((style) => (
            <MenuItem
              key={style.id}
              onSelect={() => {
                const changes: DeclarationChanges = {}
                for (const [property, entry] of Object.entries(style.declarations)) {
                  if (entry) changes[property] = entry
                }
                menu.setOpen(false)
                onApply(changes)
              }}
            >
              <span
                style={{
                  fontWeight: style.declarations['font-weight'],
                  fontFamily: style.declarations['font-family'],
                }}
              >
                {textStyleLabel(copy, style)}
              </span>
            </MenuItem>
          ))
        ) : (
          <p className="c4a-muted c4a-pad">{copy.bubble.textStylesEmpty}</p>
        )}
      </Popover>
    </>
  )
}

const SIDE_LABEL = {
  top: 'sideTop',
  right: 'sideRight',
  bottom: 'sideBottom',
  left: 'sideLeft',
} as const
const CORNER_LABEL = {
  'top-left': 'cornerTopLeft',
  'top-right': 'cornerTopRight',
  'bottom-right': 'cornerBottomRight',
  'bottom-left': 'cornerBottomLeft',
} as const

function borderStyleOf(node: ArtboardNode, scope: ArtboardStyleScope): BorderStyle {
  const style = declaredValue(node, 'border-top-style', scope)
  return BORDER_STYLES.find((entry) => entry === style) ?? 'none'
}

export function BorderControls({
  copy,
  node,
  scope,
  variables,
  onApply,
}: {
  copy: CanvasCopy
  node: ArtboardNode
  scope: ArtboardStyleScope
  variables: Record<string, string>
  onApply: (changes: DeclarationChanges) => void
}) {
  const t = copy.inspector
  const style = borderStyleOf(node, scope)
  const widths = SIDES.map((side) => declaredValue(node, `border-${side}-width`, scope) || '0px')
  const [perSide, setPerSide] = useState(!widths.every((width) => width === widths[0]))
  const labels: Record<BorderStyle, string> = {
    none: t.borderNone,
    solid: t.borderSolid,
    dashed: t.borderDashed,
    dotted: t.borderDotted,
  }
  return (
    <div className="c4a-stack c4a-w-72">
      <BubbleRow label={t.borderStyle}>
        <SelectField
          onChange={(next: BorderStyle) =>
            onApply(
              next === 'none'
                ? { border: null, 'border-style': 'none' }
                : {
                    border: null,
                    'border-style': next,
                    // Leaving "none" with width 0 would show nothing.
                    ...(px(widths[0] ?? '') ? {} : { 'border-width': '1px' }),
                    ...(style === 'none' ? { 'border-color': 'currentColor' } : {}),
                  },
            )
          }
          options={BORDER_STYLES.map((entry) => ({ value: entry, label: labels[entry] }))}
          title={t.borderStyle}
          value={style}
        />
      </BubbleRow>
      <BubbleRow label={t.borderColor}>
        <ColorField
          copy={{ variables: t.colorVariables, noVariables: t.noColorVariables }}
          disabled={style === 'none'}
          onCommit={(next) => onApply({ 'border-color': next })}
          title={t.borderColor}
          value={declaredValue(node, 'border-top-color', scope)}
          variables={variables}
        />
      </BubbleRow>
      <BubbleRow label={t.borderWidth}>
        {perSide ? null : (
          <ValueField
            disabled={style === 'none'}
            onCommit={(next) => onApply({ 'border-width': next })}
            scrub={{ step: 1, min: 0 }}
            title={t.borderWidth}
            value={widths[0] ?? '0px'}
          />
        )}
        <IconToggle
          label={t.perSide}
          onClick={() => setPerSide((current) => !current)}
          pressed={perSide}
        >
          <span className="c4a-glyph-border" />
        </IconToggle>
      </BubbleRow>
      {perSide ? (
        <div className="c4a-grid-2">
          {SIDES.map((side, index) => (
            <ValueField
              disabled={style === 'none'}
              key={side}
              label={t[SIDE_LABEL[side]].slice(0, 1)}
              onCommit={(next) => onApply({ 'border-width': null, [`border-${side}-width`]: next })}
              scrub={{ step: 1, min: 0 }}
              title={`${t.borderWidth} · ${t[SIDE_LABEL[side]]}`}
              value={widths[index] ?? '0px'}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

export function RadiusControls({
  copy,
  node,
  scope,
  onApply,
}: {
  copy: CanvasCopy
  node: ArtboardNode
  scope: ArtboardStyleScope
  onApply: (changes: DeclarationChanges) => void
}) {
  const t = copy.inspector
  const corners = radiusCorners(node, scope)
  const [perCorner, setPerCorner] = useState(!corners.uniform)
  return (
    <div className="c4a-stack c4a-w-56">
      <BubbleRow label={t.radius}>
        {perCorner ? null : (
          <ValueField
            onCommit={(next) => onApply(radiusChanges(next))}
            scrub={{ step: 1, min: 0 }}
            title={t.radius}
            value={corners.values[0] ?? '0px'}
          />
        )}
        <IconToggle
          label={t.perCorner}
          onClick={() => setPerCorner((current) => !current)}
          pressed={perCorner}
        >
          <span className="c4a-glyph-radius" />
        </IconToggle>
      </BubbleRow>
      {perCorner ? (
        <div className="c4a-grid-2">
          {CORNERS.map((corner, index) => (
            <ValueField
              key={corner}
              onCommit={(next) => onApply(radiusChanges(next, corner))}
              scrub={{ step: 1, min: 0 }}
              title={t[CORNER_LABEL[corner]]}
              value={corners.values[index] ?? '0px'}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** Padding or margin per axis (both sides of an axis together) or per side. */
export function BoxAxes({
  box,
  copy,
  node,
  scope,
  onApply,
}: {
  box: 'padding' | 'margin'
  copy: CanvasCopy
  node: ArtboardNode
  scope: ArtboardStyleScope
  onApply: (changes: DeclarationChanges) => void
}) {
  const t = copy.inspector
  const { values } = boxSides(node, box, scope)
  const [top = '0px', right = '0px', bottom = '0px', left = '0px'] = values
  const [perSide, setPerSide] = useState(top !== bottom || left !== right)
  const axis = (sides: Side[], next: string): DeclarationChanges => {
    const changes: DeclarationChanges = { [box]: null }
    for (const side of sides) changes[`${box}-${side}`] = next
    return changes
  }
  const title = box === 'padding' ? t.padding : t.margin
  const min = box === 'padding' ? 0 : undefined
  return (
    <div className="c4a-stack c4a-w-64">
      <div className="c4a-row c4a-between">
        <span className="c4a-field-label">{title}</span>
        <IconToggle
          label={`${title} · ${t.perSide}`}
          onClick={() => setPerSide((current) => !current)}
          pressed={perSide}
        >
          <span className="c4a-glyph-spacing" />
        </IconToggle>
      </div>
      {perSide ? (
        <div className="c4a-grid-2">
          {SIDES.map((side, index) => (
            <ValueField
              key={side}
              label={t[SIDE_LABEL[side]].slice(0, 1)}
              onCommit={(next) => onApply(axis([side], next))}
              scrub={{ step: 1, ...(min === undefined ? {} : { min }) }}
              title={`${title} · ${t[SIDE_LABEL[side]]}`}
              value={values[index] ?? '0px'}
            />
          ))}
        </div>
      ) : (
        <div className="c4a-grid-2">
          <ValueField
            label="H"
            onCommit={(next) => onApply(axis(['left', 'right'], next))}
            scrub={{ step: 1, ...(min === undefined ? {} : { min }) }}
            title={`${title} · ${copy.bubble.horizontal}`}
            value={left === right ? left : ''}
          />
          <ValueField
            label="V"
            onCommit={(next) => onApply(axis(['top', 'bottom'], next))}
            scrub={{ step: 1, ...(min === undefined ? {} : { min }) }}
            title={`${title} · ${copy.bubble.vertical}`}
            value={top === bottom ? top : ''}
          />
        </div>
      )}
    </div>
  )
}
