import { type ReactNode, useEffect, useMemo, useState } from 'react'
import type { ArtboardNode, ArtboardStyleScope } from '../../protocol.js'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import { artboardWidth } from '../frame/viewport.js'
import type { CanvasCopy } from '../i18n/index.js'
import { CloseIcon, PhoneIcon, PinIcon } from '../icons.js'
import { layerName } from '../layers/layer-names.js'
import { SplitPane } from '../panel/side-panel.js'
import { useCanvasTooltips } from '../tooltip/use-canvas-tooltips.js'
import type { ArtboardCommands } from '../types.js'
import { ColorFieldContext } from './color-picker.js'
import { ColorField, Hint, IconToggle, Row, Section, TextField, ValueField } from './controls.js'
import {
  declaredValue,
  diffDeclarations,
  formatDeclarations,
  looksLikeColor,
  ownDeclarations,
  pageRules,
  parseDeclarations,
  parseLength,
} from './css-values.js'
import { PropertiesTab, styleEditor } from './properties-tab.js'

type InspectorCopy = CanvasCopy['inspector']

const TABS = ['properties', 'code', 'tweaks'] as const
export type InspectorTab = (typeof TABS)[number]

export type InspectorProps = {
  editor: CanvasEditor
  /** Artboard to inspect; default the editor's active one. */
  artboardId?: string
  /** Layer tree above the properties (`<LayersPanel>`). Absent = properties take the panel. */
  layers?: ReactNode
  onClose?: () => void
  /** Goes up when something asks for the properties (the bubble's ⋯): back to that tab. */
  propertiesRequest?: number
  /** Names of the component kinds of the page, and which are atomic (bridge `kinds`). */
  components?: Readonly<Record<string, { name: string; atomic?: boolean }>>
}

/**
 * The inspector, with three tabs:
 * - Properties: controls that become CSS; without an element, the artboard itself.
 * - Code: the element's own declarations as text, the page rules matching it and the inherited
 *   values with their source, each with "set on the element".
 * - Tweaks: the `:root` variables; changing one changes the whole artboard.
 *
 * On the mobile screen every style goes to the `mobile` scope (a `@media` rule); desktop stays on
 * `style=""`. Each save is one undo step; drags send previews and save once on release.
 */
export function Inspector({
  editor,
  artboardId: requested,
  layers,
  onClose,
  propertiesRequest,
  components,
}: InspectorProps) {
  const copy = editor.copy
  const t = copy.inspector
  const artboardId = requested ?? editor.activeArtboardId
  const artboard = editor.artboards.find((entry) => entry.id === artboardId)
  const [tab, setTab] = useState<InspectorTab>('properties')
  useEffect(() => {
    if (propertiesRequest) setTab('properties')
  }, [propertiesRequest])
  const commands = useMemo(
    () => (artboardId ? editor.commandsFor(artboardId) : undefined),
    [artboardId, editor.commandsFor],
  )
  const revision = `${artboardId ? (editor.loads[artboardId] ?? 0) : 0}:${editor.revision}`
  const variables = useRootVariables(commands, revision)
  const node =
    editor.selection && editor.selection.artboardId === artboardId
      ? editor.selection.node
      : undefined
  const scope: ArtboardStyleScope = editor.viewport === 'mobile' ? 'mobile' : 'base'
  const prefix = editor.bridge?.attributePrefix
  const component = node?.kind ? components?.[node.kind] : undefined

  const mobileNotice =
    editor.viewport === 'mobile' ? (
      <p className="c4a-notice">
        <PhoneIcon size={14} />
        {t.mobileScope}
      </p>
    ) : null

  const properties =
    commands && artboard ? (
      <fieldset className="c4a-fieldset" disabled={!editor.editable}>
        {mobileNotice}
        {node ? (
          <PropertiesTab
            commands={commands}
            copy={copy}
            node={node}
            scope={scope}
            variables={variables}
            {...(prefix ? { attributePrefix: prefix } : {})}
            {...(component ? { component } : {})}
          />
        ) : (
          <ArtboardProperties
            commands={commands}
            height={artboard.height}
            name={artboard.name}
            revision={revision}
            scope={scope}
            t={t}
            variables={variables}
            width={artboardWidth(artboard.width, editor.viewport)}
          />
        )}
      </fieldset>
    ) : (
      <p className="c4a-muted c4a-pad">{copy.layersEmpty}</p>
    )

  useCanvasTooltips()
  const { htmlOf } = editor
  const colorScope = useMemo(
    () => ({
      copy: copy.colorPicker,
      pageHtml: () => (artboardId ? htmlOf(artboardId) : ''),
    }),
    [copy.colorPicker, artboardId, htmlOf],
  )

  return (
    <ColorFieldContext.Provider value={colorScope}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only stops keys from reaching the canvas. */}
      <div
        className="c4a-inspector"
        onKeyDown={(event) => {
          // Enter/Delete on a panel button or select must not reach canvas shortcuts (edit text,
          // delete the selected element).
          if (/^(Enter|Delete|Backspace| )$/.test(event.key)) event.stopPropagation()
        }}
      >
        <div className="c4a-tabs">
          <div aria-label={copy.panel} className="c4a-tab-list" role="tablist">
            {TABS.map((value) => (
              <button
                aria-selected={tab === value}
                key={value}
                onClick={() => setTab(value)}
                role="tab"
                type="button"
              >
                {value === 'properties'
                  ? t.tabProperties
                  : value === 'code'
                    ? t.tabCode
                    : t.tabTweaks}
              </button>
            ))}
          </div>
          {onClose ? (
            <IconToggle label={copy.closePanel} onClick={onClose}>
              <CloseIcon size={14} />
            </IconToggle>
          ) : null}
        </div>
        {tab === 'properties' ? (
          <div className="c4a-tab-panel c4a-tab-panel-split" role="tabpanel">
            {layers ? (
              <SplitPane bottom={properties} label={copy.resizeLayers} top={layers} />
            ) : (
              <div className="c4a-scroll">{properties}</div>
            )}
          </div>
        ) : null}
        {tab === 'code' ? (
          <div className="c4a-tab-panel c4a-scroll" role="tabpanel">
            <fieldset className="c4a-fieldset" disabled={!editor.editable}>
              {mobileNotice}
              {node && commands ? (
                <CodeTab commands={commands} copy={copy} node={node} scope={scope} />
              ) : (
                <p className="c4a-muted c4a-pad">{t.codeEmpty}</p>
              )}
            </fieldset>
          </div>
        ) : null}
        {tab === 'tweaks' ? (
          <div className="c4a-tab-panel c4a-scroll" role="tabpanel">
            <fieldset className="c4a-fieldset" disabled={!editor.editable}>
              {commands ? <TweaksTab commands={commands} copy={t} variables={variables} /> : null}
            </fieldset>
          </div>
        ) : null}
      </div>
    </ColorFieldContext.Provider>
  )
}

/** The artboard's `:root` variables, read again on every HTML change or reload. */
function useRootVariables(commands: ArtboardCommands | undefined, revision: string) {
  const [variables, setVariables] = useState<Record<string, string>>({})
  useEffect(() => {
    void revision
    if (!commands) return
    let alive = true
    void commands.getRootVariables().then((next) => {
      if (alive) setVariables(next)
    })
    return () => {
      alive = false
    }
  }, [commands, revision])
  return variables
}

/** No element selected: the artboard (its size and the `<body>` background). */
function ArtboardProperties({
  name,
  width,
  height,
  commands,
  revision,
  scope,
  t,
  variables,
}: {
  name: string
  width: number
  height?: number
  commands: ArtboardCommands
  revision: string
  scope: ArtboardStyleScope
  t: InspectorCopy
  variables: Record<string, string>
}) {
  const [body, setBody] = useState<ArtboardNode | null>(null)
  useEffect(() => {
    void revision
    let alive = true
    void commands.inspect('').then((next) => {
      if (alive) setBody(next)
    })
    return () => {
      alive = false
    }
  }, [commands, revision])
  const editor = useMemo(
    () => (body ? styleEditor(commands, body.nodeId, scope) : undefined),
    [commands, body, scope],
  )
  return (
    <Section title={name}>
      <Row label={t.width}>
        <span className="c4a-value-text">
          {`${width} px${scope === 'mobile' ? ` · ${t.mobile}` : ''}`}
        </span>
      </Row>
      <Row label={t.height}>
        <span className="c4a-value-text">{height ? `${height} px` : t.heightAuto}</span>
      </Row>
      {body && editor ? (
        <Row label={t.background}>
          <ColorField
            copy={{ variables: t.colorVariables, noVariables: t.noColorVariables }}
            onCommit={(value) => editor.apply({ 'background-color': value })}
            onPreview={(value) => editor.preview({ 'background-color': value })}
            title={t.background}
            value={declaredValue(body, 'background-color', scope)}
            variables={variables}
          />
        </Row>
      ) : null}
      <Hint>{t.artboardHint}</Hint>
    </Section>
  )
}

/**
 * The Code tab: the text is the element's `style=""` (or its mobile rule). Saves on leaving the
 * field or with ⌘Enter, sending only what changed (what left the text is removed).
 */
function CodeTab({
  node,
  scope,
  commands,
  copy,
}: {
  node: ArtboardNode
  scope: ArtboardStyleScope
  commands: ArtboardCommands
  copy: CanvasCopy
}) {
  const t = copy.inspector
  const own = ownDeclarations(node, scope)
  const text = formatDeclarations(own)
  const [draft, setDraft] = useState<string | null>(null)
  const rules = pageRules(node)

  function save() {
    if (draft === null) return
    const changes = diffDeclarations(own, parseDeclarations(draft))
    setDraft(null)
    if (Object.keys(changes).length) void commands.applyStyle(node.nodeId, changes, { scope })
  }

  return (
    <div className="c4a-code">
      <Section title={scope === 'mobile' ? t.codeOwnMobile : t.codeOwn}>
        <textarea
          aria-label={t.codeOwn}
          className="c4a-input c4a-code-input"
          onBlur={save}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              save()
            } else if (event.key === 'Escape') {
              setDraft(null)
            }
          }}
          placeholder={t.codePlaceholder}
          spellCheck={false}
          value={draft ?? text}
        />
        <Hint>{t.codeHint}</Hint>
      </Section>
      {rules.length ? (
        <Section title={t.codeRules}>
          <ul className="c4a-rules">
            {rules.map((rule, index) => (
              // Two rules may share a selector: the index (document order) breaks the tie.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above.
              <li key={`${rule.selector}-${index}`}>
                <p className="c4a-rule-selector c4a-truncate" title={rule.selector}>
                  {rule.selector}
                </p>
                {Object.entries(rule.declarations).map(([name, value]) => (
                  <p className="c4a-truncate" key={name} title={`${name}: ${value}`}>
                    <span>{name}</span>: {`${value};`}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {node.inherited.length ? (
        <Section title={t.codeInherited}>
          <ul className="c4a-inherited">
            {node.inherited.map((entry) => (
              <li key={entry.property}>
                <p className="c4a-truncate" title={`${entry.property}: ${entry.value}`}>
                  <span className="c4a-muted">
                    {t.codeFrom.replace(
                      '{{from}}',
                      `<${entry.from.tag}${entry.from.id ? `#${entry.from.id}` : ''}>`,
                    )}
                  </span>{' '}
                  <span className="c4a-mono">{entry.property}</span>{' '}
                  <span className="c4a-mono c4a-muted">{entry.value}</span>
                </p>
                <IconToggle
                  label={t.codePin.replace('{{property}}', entry.property)}
                  onClick={() =>
                    void commands.applyStyle(
                      node.nodeId,
                      { [entry.property]: entry.value },
                      { scope },
                    )
                  }
                >
                  <PinIcon size={14} />
                </IconToggle>
              </li>
            ))}
          </ul>
          <Hint>{t.codeInheritedHint.replace('{{element}}', layerName(node, copy.layer))}</Hint>
        </Section>
      ) : null}
    </div>
  )
}

/** The Tweaks tab: `:root` variables. Colors get a swatch; numbers, scrubbing; the rest, text. */
function TweaksTab({
  variables,
  commands,
  copy,
}: {
  variables: Record<string, string>
  commands: ArtboardCommands
  copy: InspectorCopy
}) {
  const entries = Object.entries(variables)
  if (!entries.length) return <p className="c4a-muted c4a-pad">{copy.tweaksEmpty}</p>
  const set = (name: string, value: string) => void commands.setRootVariable(name, value)
  const preview = (name: string, value: string) =>
    void commands.setRootVariable(name, value, { preview: true })
  return (
    <Section title={copy.tweaksTitle}>
      <Hint>{copy.tweaksHint}</Hint>
      {entries.map(([name, value]) => (
        <div className="c4a-tweak" key={name}>
          <span className="c4a-mono c4a-muted c4a-truncate" title={name}>
            {name}
          </span>
          {looksLikeColor(value) ? (
            <ColorField
              copy={{ variables: copy.colorVariables, noVariables: copy.noColorVariables }}
              onCommit={(next) => set(name, next)}
              onPreview={(next) => preview(name, next)}
              title={name}
              value={value}
              variables={{}}
            />
          ) : parseLength(value) ? (
            <ValueField
              normalize={(input) => {
                const length = parseLength(input)
                if (!length) return null
                return `${length.amount}${length.unit || parseLength(value)?.unit || ''}`
              }}
              onCommit={(next) => set(name, next)}
              onPreview={(next) => preview(name, next)}
              scrub={{ step: (parseLength(value)?.amount ?? 0) % 1 ? 0.05 : 1 }}
              title={name}
              value={value}
            />
          ) : (
            <TextField
              onCommit={(next) => {
                if (next.trim() && !/[;{}<]/.test(next)) set(name, next.trim())
              }}
              title={name}
              value={value}
            />
          )}
        </div>
      ))}
    </Section>
  )
}
