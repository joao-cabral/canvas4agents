import type { ProjectComponent } from '../../agent/components.js'
import { DEFAULT_MAX_INSERT_HTML } from '../../protocol.js'
import { type CanvasInsertable, DEFAULT_INSERTABLES } from '../insert/insertables.js'
import { LIBRARY, type LibraryItem, TOOLBAR_KINDS } from './library.js'

/** Toolbar kinds first, in `TOOLBAR_KINDS` order, then the rest of the library. */
const ORDERED: readonly LibraryItem[] = [
  ...TOOLBAR_KINDS.flatMap((kind) => LIBRARY.filter((item) => item.kind === kind)),
  ...LIBRARY.filter((item) => !TOOLBAR_KINDS.includes(item.kind)),
]

/**
 * The wireframe library as insertables: pass them as the editor's `insertables`. The toolbar
 * keeps the few of `TOOLBAR_KINDS` (with the canvas's own icons); the Insert panel has them all.
 */
export const LIBRARY_INSERTABLES: readonly CanvasInsertable[] = ORDERED.map((item) => {
  const icon = DEFAULT_INSERTABLES.find((entry) => entry.kind === item.kind)?.icon
  return {
    kind: item.kind,
    label: item.label,
    html: () => item.html,
    placement: item.placement,
    ...(item.after ? { after: item.after } : {}),
    ...(icon ? { icon } : {}),
    toolbar: TOOLBAR_KINDS.includes(item.kind),
    group: item.group,
    ...(item.keywords ? { keywords: item.keywords } : {}),
    preview: { width: item.preview, sandbox: false },
  }
})

/** The Insert panel's group for the project's components. */
export const PROJECT_GROUP = 'Project'

/** Root tags that go between a page's sections rather than inside one. */
const SECTION_TAGS = new Set(['section', 'header', 'footer', 'nav', 'main', 'aside'])

const part = (text: string) =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'x'

export type ProjectInsertableOptions = {
  /** The bridge's `maxInsertHtml`; larger ones show as disabled. Default 4000. */
  limit?: number
  /** Default {@link PROJECT_GROUP}. */
  group?: string
  /** Why a component past the limit cannot be inserted. */
  tooLarge?: (name: string, size: number, limit: number) => string
  /**
   * Style sheets of the components' artboards by artboard id (`artboardStyles` in
   * `canvas4agents/agent`): the previews load them, so they look as on their artboard.
   */
  styles?: Readonly<Record<string, string>>
}

/**
 * The project's components (`extractComponents` in `canvas4agents/agent`) as insertables, one per
 * variant, in the panel only (not the toolbar). Their HTML is the user's: the preview is
 * sandboxed.
 */
export function projectInsertables(
  components: readonly ProjectComponent[],
  options: ProjectInsertableOptions = {},
): CanvasInsertable[] {
  const limit = options.limit ?? DEFAULT_MAX_INSERT_HTML
  const group = options.group ?? PROJECT_GROUP
  const tooLarge =
    options.tooLarge ??
    ((name, size, max) =>
      `${name} has ${size} characters; the canvas inserts up to ${max}. Copy it from its artboard instead.`)
  const kinds = new Set<string>()
  return components.flatMap((component) =>
    component.variants.map((variant): CanvasInsertable => {
      const base = `project-${part(component.name)}-${part(variant.variant)}`
      let kind = base
      for (let count = 2; kinds.has(kind); count++) kind = `${base}-${count}`
      kinds.add(kind)
      const tag = /^<\s*([a-zA-Z][\w-]*)/.exec(variant.html)?.[1]?.toLowerCase() ?? ''
      const label =
        variant.variant === 'default' ? component.name : `${component.name} · ${variant.variant}`
      return {
        kind,
        label,
        html: () => variant.html,
        placement: SECTION_TAGS.has(tag) ? 'section' : 'element',
        toolbar: false,
        group,
        keywords: `${component.name} ${variant.variant} ${variant.artboard} project component`,
        preview: {
          width: 480,
          ...(options.styles?.[variant.artboard]
            ? { styles: options.styles[variant.artboard] }
            : {}),
        },
        ...(variant.html.length > limit
          ? { disabled: tooLarge(label, variant.html.length, limit) }
          : {}),
      }
    }),
  )
}

/** Insertables whose label, group, kind or keywords contain every word of `query`. */
export function searchInsertables<T extends CanvasInsertable>(
  query: string,
  insertables: readonly T[],
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...insertables]
  return insertables.filter((entry) => {
    const text =
      `${entry.label ?? ''} ${entry.group ?? ''} ${entry.kind} ${entry.keywords ?? ''}`.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}
