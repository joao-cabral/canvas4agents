import { type ReactNode, useMemo, useState } from 'react'
import type { ArtboardNode, ArtboardStyleScope } from '../../protocol.js'
import { DEFAULT_FONTS, useCanvasHost } from '../host.js'
import type { CanvasCopy } from '../i18n/index.js'
import {
  AlignBottomIcon,
  AlignCenterXIcon,
  AlignCenterYIcon,
  AlignLeftIcon,
  AlignRightIcon,
  AlignTopIcon,
  ArrowDownIcon,
  EyeIcon,
  EyeOffIcon,
  TextCenterIcon,
  TextJustifyIcon,
  TextLeftIcon,
  TextRightIcon,
} from '../icons.js'
import { layerName } from '../layers/layer-names.js'
import type { ArtboardCommands, ArtboardStyleOptions } from '../types.js'
import {
  ColorField,
  Hint,
  IconToggle,
  Row,
  Section,
  Segmented,
  SelectField,
  TextField,
  ValueField,
} from './controls.js'
import {
  type AlignTarget,
  alignChanges,
  boxChanges,
  boxSides,
  CORNERS,
  cssUrl,
  type DeclarationChanges,
  declaredValue,
  type FillKind,
  fillKind,
  flexCell,
  flexCellChanges,
  fontFamilyValue,
  formatGradient,
  formatNumber,
  imageUrl,
  layoutMode,
  normalizeLength,
  parseGradient,
  primaryFamily,
  radiusChanges,
  radiusCorners,
  SHADOW_PRESETS,
  type ShadowPreset,
  SIDES,
  type SizeMode,
  shadowPreset,
  sizeForMode,
  sizeMode,
  toHex,
} from './css-values.js'
import { ImageSourceField, LinkDestination } from './media-fields.js'

type InspectorCopy = CanvasCopy['inspector']

/** Saves and previews styles on one element, in the screen's scope. */
export function styleEditor(commands: ArtboardCommands, nodeId: string, scope: ArtboardStyleScope) {
  const apply = (changes: DeclarationChanges, options?: Omit<ArtboardStyleOptions, 'scope'>) =>
    void commands.applyStyle(nodeId, changes, { scope, ...options })
  return { apply, preview: (changes: DeclarationChanges) => apply(changes, { preview: true }) }
}

type StyleEditor = ReturnType<typeof styleEditor>
type Read = (property: string) => string
type SectionProps = { copy: InspectorCopy; editor: StyleEditor }
type ColorCopy = { variables: string; noVariables: string }

const unitless = (input: string) =>
  normalizeLength(input, { defaultUnit: '', keywords: ['normal'] })

export type PropertiesTabProps = {
  node: ArtboardNode
  commands: ArtboardCommands
  scope: ArtboardStyleScope
  variables: Record<string, string>
  copy: CanvasCopy
  /** Prefix of the page's contract attributes (`data-<prefix>-*`). Default `c4a`. */
  attributePrefix?: string
  /** Name of the component kind (instead of "Group"); atomic = only size, margin, visibility. */
  component?: { name: string; atomic?: boolean }
}

/**
 * The Properties tab with an element selected: design-tool sections mapped to CSS. Each control
 * saves ONE declaration (or a group that only makes sense together) in the screen's scope; values
 * come from `declaredValue` (declared, else computed).
 */
export function PropertiesTab({
  node,
  commands,
  scope,
  variables,
  copy: all,
  attributePrefix = 'c4a',
  component,
}: PropertiesTabProps) {
  const copy = all.inspector
  const editor = useMemo(
    () => styleEditor(commands, node.nodeId, scope),
    [commands, node.nodeId, scope],
  )
  const read = (property: string) => declaredValue(node, property, scope)
  const hasText = Boolean(node.text) || node.editableText
  const parentFlex = node.parent ? layoutMode(node.parent.display) === 'flex' : false
  const colorCopy = { variables: copy.colorVariables, noVariables: copy.noColorVariables }
  const kind = elementKind(node, attributePrefix)
  const typography = hasText ? (
    <TypographySection
      colorCopy={colorCopy}
      copy={copy}
      editor={editor}
      read={read}
      variables={variables}
    />
  ) : null
  const element = (
    <ElementSection
      attributePrefix={attributePrefix}
      commands={commands}
      copy={copy}
      kind={kind}
      node={node}
      scope={scope}
    />
  )
  const hidden = scope === 'mobile' ? read('display') === 'none' : node.hidden
  const onHide = (next: boolean) =>
    scope === 'mobile'
      ? editor.apply({ display: next ? 'none' : null })
      : void commands.setHidden(node.nodeId, next)
  const header = (
    <div className="c4a-properties-header">
      <p>{component?.name ?? layerName(node, all.layer)}</p>
      <p className="c4a-mono c4a-muted c4a-truncate">
        {`<${node.tag}${node.id ? `#${node.id}` : ''}${node.classes.length ? `.${node.classes.join('.')}` : ''}>`}
      </p>
    </div>
  )

  if (component?.atomic) {
    return (
      <div className="c4a-properties">
        {header}
        <SizeSection
          copy={copy}
          editor={editor}
          node={node}
          parentFlex={parentFlex}
          read={read}
          scope={scope}
        />
        <Section title={copy.layout}>
          <BoxField box="margin" copy={copy} editor={editor} node={node} scope={scope} />
        </Section>
        <Section title={copy.appearance}>
          <VisibilityRow copy={copy} hidden={hidden} onHide={onHide} />
        </Section>
      </div>
    )
  }

  return (
    <div className="c4a-properties">
      {header}
      {/* The most used settings of each kind come first. */}
      {kind === 'action' ? (
        <ActionSection
          colorCopy={colorCopy}
          commands={commands}
          copy={copy}
          editor={editor}
          node={node}
          read={read}
          scope={scope}
          variables={variables}
        />
      ) : null}
      {kind === 'image' ? element : null}
      {kind === 'text' ? typography : null}
      {parentFlex && node.parent ? (
        <AlignmentSection copy={copy} direction={node.parent.flexDirection} editor={editor} />
      ) : null}
      <SizeSection
        copy={copy}
        editor={editor}
        node={node}
        parentFlex={parentFlex}
        read={read}
        scope={scope}
      />
      <LayoutSection copy={copy} editor={editor} node={node} read={read} scope={scope} />
      {kind === 'text' ? null : typography}
      <AppearanceSection
        colorCopy={colorCopy}
        copy={copy}
        editor={editor}
        hidden={hidden}
        node={node}
        onHide={onHide}
        read={read}
        scope={scope}
        variables={variables}
      />
      {kind === 'image' ? null : element}
    </div>
  )
}

type ElementKind = 'action' | 'image' | 'text' | 'other'

/** Button, link or call to action; image; text; the rest (blocks). */
function elementKind(node: ArtboardNode, prefix: string): ElementKind {
  if (
    node.tag === 'a' ||
    node.tag === 'button' ||
    node.attributes[`data-${prefix}-cta`] !== undefined ||
    node.attributes.role === 'button'
  ) {
    return 'action'
  }
  if (node.tag === 'img') return 'image'
  return node.editableText ? 'text' : 'other'
}

function NewTabSwitch({
  copy,
  node,
  commands,
}: {
  copy: InspectorCopy
  node: ArtboardNode
  commands: ArtboardCommands
}) {
  return (
    <label className="c4a-check c4a-between">
      {copy.linkNewTab}
      <input
        aria-checked={node.attributes.target === '_blank'}
        checked={node.attributes.target === '_blank'}
        className="c4a-switch"
        onChange={(event) =>
          void commands.setAttribute(node.nodeId, 'target', event.target.checked ? '_blank' : null)
        }
        role="switch"
        type="checkbox"
      />
    </label>
  )
}

/** Button or link: text, destination, colors and radius, at the top. */
function ActionSection({
  copy,
  editor,
  node,
  read,
  scope,
  commands,
  variables,
  colorCopy,
}: SectionProps & {
  node: ArtboardNode
  read: Read
  scope: ArtboardStyleScope
  commands: ArtboardCommands
  variables: Record<string, string>
  colorCopy: ColorCopy
}) {
  const corners = radiusCorners(node, scope)
  return (
    <Section title={copy.quickAction}>
      {node.editableText && node.childCount > 1 ? <Hint>{copy.quickTextHint}</Hint> : null}
      {node.editableText && node.childCount <= 1 ? (
        <Row label={copy.quickText}>
          <TextField
            onCommit={(value) => {
              if (value.trim()) void commands.setText(node.nodeId, value)
            }}
            title={copy.quickText}
            value={node.text}
          />
        </Row>
      ) : null}
      {node.tag === 'a' ? (
        <>
          <Row label={copy.linkHref}>
            <LinkDestination
              commands={commands}
              node={node}
              pickLabel={copy.linkPick}
              placeholder="#section or https://"
              title={copy.linkHref}
            />
          </Row>
          <NewTabSwitch commands={commands} copy={copy} node={node} />
        </>
      ) : null}
      <Row label={copy.quickBackground}>
        <ColorField
          copy={colorCopy}
          onCommit={(value) =>
            editor.apply({ 'background-color': value, 'background-image': 'none' })
          }
          onPreview={(value) => editor.preview({ 'background-color': value })}
          title={copy.quickBackground}
          value={read('background-color')}
          variables={variables}
        />
      </Row>
      <Row label={copy.quickTextColor}>
        <ColorField
          copy={colorCopy}
          onCommit={(value) => editor.apply({ color: value })}
          onPreview={(value) => editor.preview({ color: value })}
          title={copy.quickTextColor}
          value={read('color')}
          variables={variables}
        />
      </Row>
      <Row label={copy.radius}>
        <ValueField
          onCommit={(value) => editor.apply(radiusChanges(value))}
          onPreview={(value) => editor.preview(radiusChanges(value))}
          scrub={{ step: 1, min: 0 }}
          title={copy.radius}
          value={corners.values[0] ?? '0px'}
        />
      </Row>
    </Section>
  )
}

function AlignmentSection({ copy, editor, direction }: SectionProps & { direction: string }) {
  const buttons: { target: AlignTarget; label: string; icon: ReactNode }[] = [
    { target: 'left', label: copy.alignLeft, icon: <AlignLeftIcon /> },
    { target: 'center-x', label: copy.alignCenterX, icon: <AlignCenterXIcon /> },
    { target: 'right', label: copy.alignRight, icon: <AlignRightIcon /> },
    { target: 'top', label: copy.alignTop, icon: <AlignTopIcon /> },
    { target: 'center-y', label: copy.alignCenterY, icon: <AlignCenterYIcon /> },
    { target: 'bottom', label: copy.alignBottom, icon: <AlignBottomIcon /> },
  ]
  return (
    <Section title={copy.alignment}>
      <div className="c4a-row c4a-between">
        {buttons.map(({ target, label, icon }) => (
          <IconToggle
            key={target}
            label={label}
            onClick={() => editor.apply(alignChanges(direction, target))}
          >
            {icon}
          </IconToggle>
        ))}
      </div>
    </Section>
  )
}

function SizeSection({
  copy,
  editor,
  node,
  read,
  scope,
  parentFlex,
}: SectionProps & {
  node: ArtboardNode
  read: Read
  scope: ArtboardStyleScope
  parentFlex: boolean
}) {
  const position = read('position')
  const absolute = position === 'absolute' || position === 'fixed'
  // Free position = a `relative` offset (the element keeps its place in the column). `absolute`
  // only shows when the page already has it; the panel does not create it.
  const free =
    position === 'relative' &&
    Boolean(
      declaredValue(node, 'left', scope, { computed: false }) ||
        declaredValue(node, 'top', scope, { computed: false }),
    )
  const mode = absolute ? 'absolute' : free ? 'free' : 'flow'
  const modes: { value: SizeMode; label: string }[] = [
    { value: 'fixed', label: copy.sizeFixed },
    { value: 'hug', label: copy.sizeHug },
    { value: 'fill', label: copy.sizeFill },
  ]
  return (
    <Section title={copy.size}>
      {(['width', 'height'] as const).map((axis) => {
        // Without falling back to computed: width is always px and would hide the mode.
        const declared = declaredValue(node, axis, scope, { computed: false })
        const current = axis === 'width' ? node.rect.width : node.rect.height
        return (
          <Row key={axis} label={axis === 'width' ? copy.width : copy.height}>
            <ValueField
              label={axis === 'width' ? 'W' : 'H'}
              onCommit={(value) => editor.apply({ [axis]: value })}
              onPreview={(value) => editor.preview({ [axis]: value })}
              placeholder={`${Math.round(current)}px`}
              scrub={{ step: 1, min: 0 }}
              title={axis === 'width' ? copy.width : copy.height}
              value={declared || `${Math.round(current)}px`}
            />
            <SelectField
              onChange={(next) => editor.apply({ [axis]: sizeForMode(next, current, axis) })}
              options={modes}
              title={copy.sizeMode}
              value={sizeMode(declared)}
            />
          </Row>
        )
      })}
      <Row label={copy.position}>
        <Segmented
          label={copy.position}
          onChange={(next) =>
            editor.apply(
              next === 'free'
                ? { position: 'relative', left: '0px', top: '0px', right: null, bottom: null }
                : next === 'flow'
                  ? { position: null, top: null, left: null, right: null, bottom: null }
                  : {},
            )
          }
          options={[
            { value: 'flow', label: copy.positionFlow },
            { value: 'free', label: copy.positionFree },
            ...(absolute ? [{ value: 'absolute', label: copy.positionAbsolute }] : []),
          ]}
          value={mode}
        />
      </Row>
      {mode !== 'flow' ? <Hint>{copy.positionFreeHint}</Hint> : null}
      {mode !== 'flow' ? (
        <Row label={copy.offset}>
          <ValueField
            label="X"
            onCommit={(value) => editor.apply({ left: value })}
            onPreview={(value) => editor.preview({ left: value })}
            scrub={{ step: 1 }}
            title={copy.offsetLeft}
            value={read('left')}
          />
          <ValueField
            label="Y"
            onCommit={(value) => editor.apply({ top: value })}
            onPreview={(value) => editor.preview({ top: value })}
            scrub={{ step: 1 }}
            title={copy.offsetTop}
            value={read('top')}
          />
        </Row>
      ) : null}
      {parentFlex ? (
        <Row label={copy.grow}>
          <ValueField
            normalize={(input) => normalizeLength(input, { defaultUnit: '', keywords: [] })}
            onCommit={(value) => editor.apply({ 'flex-grow': value })}
            onPreview={(value) => editor.preview({ 'flex-grow': value })}
            scrub={{ step: 1, min: 0 }}
            title={copy.grow}
            value={read('flex-grow') || '0'}
          />
        </Row>
      ) : null}
    </Section>
  )
}

const AXIS = ['start', 'center', 'end'] as const

function LayoutSection({
  copy,
  editor,
  node,
  read,
  scope,
}: SectionProps & { node: ArtboardNode; read: Read; scope: ArtboardStyleScope }) {
  const mode = layoutMode(read('display'))
  const direction = read('flex-direction') || 'row'
  const cell = flexCell(direction, read('justify-content'), read('align-items'))
  const spread = read('justify-content') === 'space-between'
  const columns = gridColumns(read('grid-template-columns'))
  return (
    <Section title={copy.layout}>
      <Segmented
        label={copy.layout}
        onChange={(next) => {
          if (next === mode) return
          const pageDeclares = node.rules.some((rule) => rule.declarations.display)
          editor.apply(
            next === 'flex'
              ? { display: 'flex', 'flex-direction': direction, gap: read('gap') || '16px' }
              : next === 'grid'
                ? {
                    display: 'grid',
                    'grid-template-columns': 'repeat(2, minmax(0, 1fr))',
                    gap: read('gap') || '16px',
                  }
                : { display: pageDeclares ? 'block' : null },
          )
        }}
        options={[
          { value: 'none', label: copy.layoutNone },
          { value: 'flex', label: copy.layoutStack },
          { value: 'grid', label: copy.layoutGrid },
        ]}
        value={mode}
      />
      {mode === 'flex' ? (
        <>
          <Row label={copy.direction}>
            <Segmented
              label={copy.direction}
              onChange={(next) => editor.apply({ 'flex-direction': next })}
              options={[
                { value: 'row', label: copy.directionRow, icon: <span aria-hidden>→</span> },
                { value: 'column', label: copy.directionColumn, icon: <ArrowDownIcon size={14} /> },
              ]}
              value={direction.startsWith('column') ? 'column' : 'row'}
            />
            <IconToggle
              label={copy.wrap}
              onClick={() =>
                editor.apply({ 'flex-wrap': read('flex-wrap') === 'wrap' ? 'nowrap' : 'wrap' })
              }
              pressed={read('flex-wrap') === 'wrap'}
            >
              <span aria-hidden>↵</span>
            </IconToggle>
          </Row>
          <Row label={copy.distribute}>
            {/* biome-ignore lint/a11y/useSemanticElements: a 3×3 toggle grid, not a table. */}
            <div aria-label={copy.distribute} className="c4a-align-grid" role="group">
              {[0, 1, 2].flatMap((y) =>
                [0, 1, 2].map((x) => (
                  <button
                    aria-label={copy.alignCell
                      .replace('{{x}}', copy.axisX[AXIS[x] ?? 'start'])
                      .replace('{{y}}', copy.axisY[AXIS[y] ?? 'start'])}
                    aria-pressed={cell.x === x && cell.y === y}
                    key={`${x}-${y}`}
                    onClick={() => editor.apply(flexCellChanges(direction, x, y))}
                    type="button"
                  >
                    <span />
                  </button>
                )),
              )}
            </div>
            <IconToggle
              label={copy.spaceBetween}
              onClick={() =>
                editor.apply({ 'justify-content': spread ? 'flex-start' : 'space-between' })
              }
              pressed={spread}
            >
              <TextJustifyIcon size={14} />
            </IconToggle>
          </Row>
        </>
      ) : null}
      {mode === 'grid' ? (
        <Row label={copy.columns}>
          <ValueField
            normalize={(input) => {
              const count = Number.parseInt(input, 10)
              return count >= 1 && count <= 12 ? String(count) : null
            }}
            onCommit={(value) =>
              editor.apply({ 'grid-template-columns': `repeat(${value}, minmax(0, 1fr))` })
            }
            scrub={{ step: 1, min: 1, max: 12 }}
            title={copy.columns}
            value={String(columns)}
          />
        </Row>
      ) : null}
      {mode !== 'none' ? (
        <Row label={copy.gap}>
          <ValueField
            onCommit={(value) => editor.apply({ gap: value })}
            onPreview={(value) => editor.preview({ gap: value })}
            scrub={{ step: 1, min: 0 }}
            title={copy.gap}
            value={read('gap') === 'normal' ? '0px' : read('gap')}
          />
        </Row>
      ) : null}
      <BoxField box="padding" copy={copy} editor={editor} node={node} scope={scope} />
      <BoxField box="margin" copy={copy} editor={editor} node={node} scope={scope} />
    </Section>
  )
}

function gridColumns(value: string) {
  const repeat = /repeat\(\s*(\d+)/.exec(value)
  if (repeat?.[1]) return Number(repeat[1])
  const tracks = value.trim() && value !== 'none' ? value.trim().split(/\s+(?![^(]*\))/).length : 1
  return Math.max(1, tracks)
}

/** Padding/margin: one field for the four sides, or one per side. */
function BoxField({
  box,
  copy,
  editor,
  node,
  scope,
}: SectionProps & { box: 'padding' | 'margin'; node: ArtboardNode; scope: ArtboardStyleScope }) {
  const sides = boxSides(node, box, scope)
  const [split, setSplit] = useState(!sides.uniform)
  const label = box === 'padding' ? copy.padding : copy.margin
  const sideLabels = [copy.sideTop, copy.sideRight, copy.sideBottom, copy.sideLeft]
  const scrub = box === 'padding' ? { step: 1, min: 0 } : { step: 1 }
  return (
    <>
      <Row label={label}>
        {split ? (
          <span className="c4a-flex" />
        ) : (
          <ValueField
            normalize={(input) =>
              normalizeLength(input, { keywords: box === 'margin' ? ['auto'] : [] })
            }
            onCommit={(value) => editor.apply(boxChanges(box, value))}
            onPreview={(value) => editor.preview(boxChanges(box, value))}
            scrub={scrub}
            title={label}
            value={sides.values[0] ?? '0px'}
          />
        )}
        <IconToggle
          label={copy.perSide}
          onClick={() => setSplit((current) => !current)}
          pressed={split}
        >
          <span className="c4a-glyph-spacing" />
        </IconToggle>
      </Row>
      {split ? (
        <div className="c4a-grid-2 c4a-indent">
          {SIDES.map((side, index) => (
            <ValueField
              key={side}
              label={sideLabels[index]?.charAt(0)}
              onCommit={(value) => editor.apply(boxChanges(box, value, side))}
              onPreview={(value) => editor.preview(boxChanges(box, value, side))}
              scrub={scrub}
              title={`${label} · ${sideLabels[index]}`}
              value={sides.values[index] ?? '0px'}
            />
          ))}
        </div>
      ) : null}
    </>
  )
}

const WEIGHTS = ['100', '200', '300', '400', '500', '600', '700', '800', '900'] as const

function TypographySection({
  copy,
  editor,
  read,
  variables,
  colorCopy,
}: SectionProps & { read: Read; variables: Record<string, string>; colorCopy: ColorCopy }) {
  const fonts = useCanvasHost().fonts ?? DEFAULT_FONTS
  const family = read('font-family')
  const variable = /^var\((--[\w-]+)\)$/.exec(family.trim())?.[1]
  const primary = primaryFamily(family)
  const known = fonts.find((font) => font.family.toLowerCase() === primary.toLowerCase())
  const fontVariables = Object.keys(variables).filter((name) => /font/i.test(name))
  const current = variable ? `var(${variable})` : known ? known.family : `raw:${primary}`
  const options = [
    ...fontVariables.map((name) => ({ value: `var(${name})`, label: name })),
    ...(known || variable || !primary ? [] : [{ value: `raw:${primary}`, label: primary }]),
    ...fonts.map((font) => ({
      value: font.family,
      label: font.family,
      style: { fontFamily: `"${font.family}"` },
    })),
  ]
  const weight = read('font-weight')
  const transform = read('text-transform') || 'none'

  function pickFamily(value: string) {
    if (value.startsWith('raw:')) return
    if (value.startsWith('var(')) {
      editor.apply({ 'font-family': value })
      return
    }
    const font = fonts.find((entry) => entry.family === value)
    if (font) {
      editor.apply(
        { 'font-family': fontFamilyValue(font) },
        font.href ? { fontHref: font.href } : undefined,
      )
    }
  }

  return (
    <Section title={copy.typography}>
      <SelectField
        onChange={pickFamily}
        options={options}
        title={copy.fontFamily}
        value={current}
      />
      <div className="c4a-grid-2">
        <ValueField
          label="T"
          onCommit={(value) => editor.apply({ 'font-size': value })}
          onPreview={(value) => editor.preview({ 'font-size': value })}
          scrub={{ step: 1, min: 1 }}
          title={copy.fontSize}
          value={read('font-size')}
        />
        <SelectField
          onChange={(value) => editor.apply({ 'font-weight': value })}
          options={WEIGHTS.map((value) => ({
            value,
            label: `${value} · ${copy.weights[value] ?? ''}`,
          }))}
          title={copy.fontWeight}
          value={WEIGHTS.find((value) => value === weight) ?? (weight === 'bold' ? '700' : '400')}
        />
        <ValueField
          label="↕"
          normalize={unitless}
          onCommit={(value) => editor.apply({ 'line-height': value })}
          onPreview={(value) => editor.preview({ 'line-height': value })}
          scrub={{ step: 0.05, min: 0 }}
          title={copy.lineHeight}
          value={lineHeightValue(read('line-height'), read('font-size'))}
        />
        <ValueField
          label="↔"
          normalize={(input) => normalizeLength(input, { keywords: ['normal'] })}
          onCommit={(value) => editor.apply({ 'letter-spacing': value })}
          onPreview={(value) => editor.preview({ 'letter-spacing': value })}
          scrub={{ step: 0.1 }}
          title={copy.letterSpacing}
          value={read('letter-spacing') === 'normal' ? '0px' : read('letter-spacing')}
        />
      </div>
      <Segmented
        label={copy.textAlign}
        onChange={(value) => editor.apply({ 'text-align': value })}
        options={[
          { value: 'left', label: copy.textLeft, icon: <TextLeftIcon size={14} /> },
          { value: 'center', label: copy.textCenter, icon: <TextCenterIcon size={14} /> },
          { value: 'right', label: copy.textRight, icon: <TextRightIcon size={14} /> },
          { value: 'justify', label: copy.textJustify, icon: <TextJustifyIcon size={14} /> },
        ]}
        value={textAlign(read('text-align'))}
      />
      <Row label={copy.color}>
        <ColorField
          copy={colorCopy}
          onCommit={(value) => editor.apply({ color: value })}
          onPreview={(value) => editor.preview({ color: value })}
          title={copy.color}
          value={read('color')}
          variables={variables}
        />
      </Row>
      <Row label={copy.textTransform}>
        <Segmented
          label={copy.textTransform}
          onChange={(value) => editor.apply({ 'text-transform': value })}
          options={[
            { value: 'none', label: '—' },
            { value: 'uppercase', label: 'AA' },
            { value: 'lowercase', label: 'aa' },
            { value: 'capitalize', label: 'Aa' },
          ]}
          value={transform}
        />
      </Row>
    </Section>
  )
}

/** Computed `line-height` is px: show the ratio over the size, which is what people type. */
function lineHeightValue(value: string, fontSize: string) {
  if (value === 'normal' || !value.endsWith('px')) return value
  const size = Number.parseFloat(fontSize)
  const height = Number.parseFloat(value)
  return size > 0 ? formatNumber(height / size) : value
}

function textAlign(value: string) {
  if (value === 'start') return 'left'
  if (value === 'end') return 'right'
  return value
}

function AppearanceSection({
  copy,
  editor,
  node,
  read,
  scope,
  variables,
  colorCopy,
  hidden,
  onHide,
}: SectionProps & {
  node: ArtboardNode
  read: Read
  scope: ArtboardStyleScope
  variables: Record<string, string>
  colorCopy: ColorCopy
  hidden: boolean
  onHide: (hidden: boolean) => void
}) {
  const [pendingFill, setPendingFill] = useState<FillKind>()
  const kind = pendingFill ?? fillKind(node, scope)
  const background = read('background-color')
  const image = read('background-image')
  const gradient = parseGradient(image)
  const opacity = Number.parseFloat(read('opacity') || '1')
  const corners = radiusCorners(node, scope)
  const [splitRadius, setSplitRadius] = useState(!corners.uniform)
  const shadow = read('box-shadow')
  const preset = shadowPreset(shadow)
  const cornerLabels = [
    copy.cornerTopLeft,
    copy.cornerTopRight,
    copy.cornerBottomRight,
    copy.cornerBottomLeft,
  ]
  const borderStyle = read('border-top-style') || 'none'

  function setFill(next: FillKind) {
    setPendingFill(next === 'image' ? 'image' : undefined)
    const color = toHex(background) ?? '#ffffff'
    if (next === 'none')
      editor.apply({ 'background-color': 'transparent', 'background-image': 'none' })
    if (next === 'color') editor.apply({ 'background-color': color, 'background-image': 'none' })
    if (next === 'gradient') {
      editor.apply({
        'background-image': formatGradient({ angle: 180, from: color, to: '#000000' }),
      })
    }
  }

  function setImage(url: string) {
    const value = cssUrl(url)
    if (!value) return
    setPendingFill(undefined)
    editor.apply({
      'background-image': value,
      'background-size':
        read('background-size') === 'auto' ? 'cover' : read('background-size') || 'cover',
      'background-position': 'center',
    })
  }

  const gradientField = (key: 'from' | 'to', label: string) =>
    gradient ? (
      <Row label={label}>
        <ColorField
          copy={colorCopy}
          onCommit={(next) =>
            editor.apply({ 'background-image': formatGradient({ ...gradient, [key]: next }) })
          }
          onPreview={(next) =>
            editor.preview({ 'background-image': formatGradient({ ...gradient, [key]: next }) })
          }
          title={label}
          value={gradient[key]}
          variables={{}}
        />
      </Row>
    ) : null

  return (
    <Section title={copy.appearance}>
      <Row label={copy.fill}>
        <SelectField
          onChange={setFill}
          options={[
            { value: 'none', label: copy.fillNone },
            { value: 'color', label: copy.fillColor },
            { value: 'gradient', label: copy.fillGradient },
            { value: 'image', label: copy.fillImage },
          ]}
          title={copy.fill}
          value={kind}
        />
      </Row>
      {kind === 'color' ? (
        <Row label={copy.fillColor}>
          <ColorField
            copy={colorCopy}
            onCommit={(value) =>
              editor.apply({ 'background-color': value, 'background-image': 'none' })
            }
            onPreview={(value) => editor.preview({ 'background-color': value })}
            title={copy.fillColor}
            value={background}
            variables={variables}
          />
        </Row>
      ) : null}
      {kind === 'gradient' ? (
        gradient ? (
          <>
            {gradientField('from', copy.gradientFrom)}
            {gradientField('to', copy.gradientTo)}
            <Row label={copy.gradientAngle}>
              <ValueField
                normalize={(input) => {
                  const angle = Number.parseFloat(input)
                  return Number.isFinite(angle) ? formatNumber(angle) : null
                }}
                onCommit={(value) =>
                  editor.apply({
                    'background-image': formatGradient({ ...gradient, angle: Number(value) }),
                  })
                }
                onPreview={(value) =>
                  editor.preview({
                    'background-image': formatGradient({ ...gradient, angle: Number(value) }),
                  })
                }
                scrub={{ step: 1 }}
                title={copy.gradientAngle}
                value={formatNumber(gradient.angle)}
              />
            </Row>
          </>
        ) : (
          <Hint>{copy.gradientComplex}</Hint>
        )
      ) : null}
      {kind === 'image' ? (
        <>
          <Row label={copy.fillImage}>
            <ImageSourceField
              libraryLabel={copy.imageLibrary}
              onChange={setImage}
              title={copy.imageUrl}
              uploadLabel={copy.imageUpload}
              value={imageUrl(image)}
            />
          </Row>
          <Row label={copy.imageFit}>
            <SelectField
              onChange={(value) => editor.apply({ 'background-size': value })}
              options={[
                { value: 'cover', label: copy.fitCover },
                { value: 'contain', label: copy.fitContain },
                { value: 'auto', label: copy.fitNone },
              ]}
              title={copy.imageFit}
              value={read('background-size') || 'auto'}
            />
          </Row>
        </>
      ) : null}
      <Row label={copy.opacity}>
        <ValueField
          normalize={(input) => {
            const percent = Number.parseFloat(input)
            return Number.isFinite(percent)
              ? formatNumber(Math.min(100, Math.max(0, percent)) / 100)
              : null
          }}
          onCommit={(value) => editor.apply({ opacity: value === '1' ? null : value })}
          title={copy.opacity}
          value={`${formatNumber(opacity * 100)}%`}
        />
        <input
          aria-label={copy.opacity}
          className="c4a-range"
          max={100}
          min={0}
          onChange={(event) =>
            editor.preview({ opacity: String(Number(event.target.value) / 100) })
          }
          onKeyUp={(event) =>
            editor.apply({ opacity: String(Number(event.currentTarget.value) / 100) })
          }
          onPointerUp={(event) =>
            editor.apply({ opacity: String(Number(event.currentTarget.value) / 100) })
          }
          type="range"
          value={Math.round(opacity * 100)}
        />
      </Row>
      <Row label={copy.radius}>
        {splitRadius ? (
          <span className="c4a-flex" />
        ) : (
          <ValueField
            onCommit={(value) => editor.apply(radiusChanges(value))}
            onPreview={(value) => editor.preview(radiusChanges(value))}
            scrub={{ step: 1, min: 0 }}
            title={copy.radius}
            value={corners.values[0] ?? '0px'}
          />
        )}
        <IconToggle
          label={copy.perCorner}
          onClick={() => setSplitRadius((current) => !current)}
          pressed={splitRadius}
        >
          <span className="c4a-glyph-radius" />
        </IconToggle>
      </Row>
      {splitRadius ? (
        <div className="c4a-grid-2 c4a-indent">
          {CORNERS.map((corner, index) => (
            <ValueField
              key={corner}
              onCommit={(value) => editor.apply(radiusChanges(value, corner))}
              onPreview={(value) => editor.preview(radiusChanges(value, corner))}
              scrub={{ step: 1, min: 0 }}
              title={`${copy.radius} · ${cornerLabels[index]}`}
              value={corners.values[index] ?? '0px'}
            />
          ))}
        </div>
      ) : null}
      <Row label={copy.border}>
        <ValueField
          onCommit={(value) =>
            editor.apply({
              'border-width': value,
              ...(borderStyle === 'none' ? { 'border-style': 'solid' } : {}),
            })
          }
          onPreview={(value) => editor.preview({ 'border-width': value })}
          scrub={{ step: 1, min: 0 }}
          title={copy.borderWidth}
          value={borderStyle === 'none' ? '0px' : read('border-top-width')}
        />
        <SelectField
          onChange={(value) => editor.apply({ 'border-style': value })}
          options={[
            { value: 'none', label: copy.borderNone },
            { value: 'solid', label: copy.borderSolid },
            { value: 'dashed', label: copy.borderDashed },
            { value: 'dotted', label: copy.borderDotted },
          ]}
          title={copy.borderStyle}
          value={borderStyle}
        />
      </Row>
      {borderStyle !== 'none' ? (
        <Row label={copy.borderColor}>
          <ColorField
            copy={colorCopy}
            onCommit={(value) => editor.apply({ 'border-color': value })}
            onPreview={(value) => editor.preview({ 'border-color': value })}
            title={copy.borderColor}
            value={read('border-top-color')}
            variables={variables}
          />
        </Row>
      ) : null}
      <Row label={copy.shadow}>
        <SelectField
          onChange={(value: ShadowPreset) => {
            if (value !== 'custom') editor.apply({ 'box-shadow': SHADOW_PRESETS[value] })
          }}
          options={[
            { value: 'none', label: copy.shadowNone },
            { value: 'sm', label: copy.shadowSm },
            { value: 'md', label: copy.shadowMd },
            { value: 'lg', label: copy.shadowLg },
            { value: 'custom', label: copy.shadowCustom },
          ]}
          title={copy.shadow}
          value={preset}
        />
      </Row>
      {preset === 'custom' ? (
        <TextField
          onCommit={(value) => {
            if (!/[;{}<]/.test(value)) editor.apply({ 'box-shadow': value.trim() || null })
          }}
          title={copy.shadowCustom}
          value={shadow}
        />
      ) : null}
      <VisibilityRow copy={copy} hidden={hidden} onHide={onHide} />
    </Section>
  )
}

function VisibilityRow({
  copy,
  hidden,
  onHide,
}: {
  copy: InspectorCopy
  hidden: boolean
  onHide: (hidden: boolean) => void
}) {
  return (
    <Row label={copy.visibility}>
      <Segmented
        label={copy.visibility}
        onChange={(value) => onHide(value === 'hidden')}
        options={[
          { value: 'visible', label: copy.visible, icon: <EyeIcon size={14} /> },
          { value: 'hidden', label: copy.hidden, icon: <EyeOffIcon size={14} /> },
        ]}
        value={hidden ? 'hidden' : 'visible'}
      />
    </Row>
  )
}

function markerExplanation(name: string, prefix: string, copy: InspectorCopy) {
  const key = name.slice(`data-${prefix}-`.length)
  // The name comes from the HTML: `constructor`/`toString` must not become an explanation.
  return (Object.hasOwn(copy.markers, key) ? copy.markers[key] : undefined) ?? copy.markerOther
}

function ElementSection({
  copy,
  node,
  commands,
  scope,
  kind,
  attributePrefix,
}: {
  copy: InspectorCopy
  node: ArtboardNode
  commands: ArtboardCommands
  scope: ArtboardStyleScope
  kind: ElementKind
  attributePrefix: string
}) {
  const markerPrefix = `data-${attributePrefix}-`
  const markers = Object.entries(node.attributes).filter(([name]) => name.startsWith(markerPrefix))
  // A button's link is already at the top (`ActionSection`).
  const isLink = node.tag === 'a' && kind !== 'action'
  const isImage = node.tag === 'img'
  if (!isLink && !isImage && !markers.length) return null
  const setAttribute = (name: string, value: string | null) =>
    void commands.setAttribute(node.nodeId, name, value)

  return (
    <Section title={copy.element}>
      {isLink ? (
        <>
          <Row label={copy.linkHref}>
            <LinkDestination
              commands={commands}
              node={node}
              pickLabel={copy.linkPick}
              placeholder="#section or https://"
              title={copy.linkHref}
            />
          </Row>
          <NewTabSwitch commands={commands} copy={copy} node={node} />
        </>
      ) : null}
      {isImage ? (
        <>
          <Row label={copy.imageSrc}>
            <ImageSourceField
              libraryLabel={copy.imageLibrary}
              onChange={(src) => setAttribute('src', src)}
              title={copy.imageSrc}
              uploadLabel={copy.imageUpload}
              value={node.attributes.src ?? ''}
            />
          </Row>
          <Row label={copy.imageAlt}>
            <TextField
              onCommit={(value) => setAttribute('alt', value)}
              title={copy.imageAlt}
              value={node.attributes.alt ?? ''}
            />
          </Row>
          <Row label={copy.imageFit}>
            <SelectField
              onChange={(value) =>
                void commands.applyStyle(node.nodeId, { 'object-fit': value }, { scope })
              }
              options={[
                { value: 'cover', label: copy.fitCover },
                { value: 'contain', label: copy.fitContain },
                { value: 'fill', label: copy.fitFill },
                { value: 'none', label: copy.fitNone },
              ]}
              title={copy.imageFit}
              value={node.styles['object-fit'] || 'fill'}
            />
          </Row>
        </>
      ) : null}
      {markers.length ? (
        <div className="c4a-stack">
          <Hint>{copy.markersIntro}</Hint>
          {markers.map(([name, value]) => (
            <div className="c4a-marker" key={name}>
              <p className="c4a-mono c4a-truncate">
                {name}
                {value ? `="${value}"` : ''}
              </p>
              <p className="c4a-muted">{markerExplanation(name, attributePrefix, copy)}</p>
            </div>
          ))}
        </div>
      ) : null}
    </Section>
  )
}
