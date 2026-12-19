import type { ReactNode } from 'react'
import type { CanvasCopy } from '../i18n/index.js'
import { ButtonIcon, DividerIcon, ImageIcon, SectionIcon, TextIcon } from '../icons.js'

/**
 * Something a person can put on an artboard from the toolbar: pick it, then click where it goes
 * (or drag its button onto the artboard). Plug in your own components the same way.
 */
export type CanvasInsertable = {
  /** Unique id (`[a-z0-9-]`). */
  kind: string
  /** Toolbar label; default `copy.insertKinds[kind]`. */
  label?: string
  icon?: ReactNode
  /** HTML of the new element. Keep it small and self-contained (inline styles). */
  html: (copy: CanvasCopy) => string
  /** `section` = goes between sections; `element` (default) = anywhere in the flow. */
  placement?: 'section' | 'element'
  /** What happens right after: `text` opens its text for editing, `image` opens the image picker. */
  after?: 'text' | 'image'
  /**
   * Shown in the bottom toolbar. Default `true`; `false` keeps it insertable (`toggleInsert`, a
   * host's own panel) without a toolbar button.
   */
  toolbar?: boolean
  /** Section of the Insert panel (`canvas4agents/react/library`). */
  group?: string
  /** More words the Insert panel's search matches, separated by spaces. */
  keywords?: string
  /**
   * The Insert panel's preview tile. `width`: px the HTML renders at before it is scaled into the
   * tile (default 480). `sandbox` (default `true`): render it in a sandboxed frame; `false` renders
   * it in a shadow root, cheaper, for HTML you wrote yourself. `styles`: style sheets (`<style>`,
   * `<link rel="stylesheet">`) the sandboxed frame loads first, such as the page's the HTML comes
   * from.
   */
  preview?: { width?: number; sandbox?: boolean; styles?: string }
  /** Shown but cannot be inserted; the text says why (in the panel's status). */
  disabled?: string
}

function escapeText(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function randomSuffix() {
  return Math.random().toString(36).slice(2, 8)
}

/** Generic examples: Text, Button, Image, Divider and Section. */
export const DEFAULT_INSERTABLES: readonly CanvasInsertable[] = [
  {
    kind: 'text',
    icon: <TextIcon />,
    after: 'text',
    html: (copy) => `<p>${escapeText(copy.insertSamples.text)}</p>`,
  },
  {
    kind: 'button',
    icon: <ButtonIcon />,
    after: 'text',
    html: (copy) =>
      `<a href="#" style="display: inline-block; align-self: flex-start; padding: 12px 24px; border-radius: 8px; background-color: #111827; color: #ffffff; font-weight: 600; text-decoration: none;">${escapeText(copy.insertSamples.button)}</a>`,
  },
  {
    kind: 'image',
    icon: <ImageIcon />,
    after: 'image',
    html: (copy) =>
      `<img alt="${escapeText(copy.insertSamples.image)}" style="display: block; width: 100%; max-width: 480px; aspect-ratio: 16 / 9; object-fit: cover; background-color: #e5e7eb;">`,
  },
  {
    kind: 'divider',
    icon: <DividerIcon />,
    html: () =>
      '<hr style="border: 0; border-top: 1px solid currentColor; opacity: 0.15; margin: 24px 0;">',
  },
  {
    kind: 'section',
    icon: <SectionIcon />,
    placement: 'section',
    html: () =>
      `<section id="section-${randomSuffix()}" style="padding: 64px 24px; min-height: 160px;"></section>`,
  },
]

export function insertableLabel(insertable: CanvasInsertable, copy: CanvasCopy) {
  return insertable.label ?? copy.insertKinds[insertable.kind] ?? insertable.kind
}
