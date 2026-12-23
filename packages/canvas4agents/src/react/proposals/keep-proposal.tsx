// "Keep this" on a proposal: an artboard of a group (variations made together, such as an agent's
// "Proposal A" and "Proposal B") keeps its place and the rest of its group goes, with an undo.
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { type ScreenItem, type ScreenSync, takeScreenPlace } from '../../agent/screens.js'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import { CheckIcon } from '../icons.js'
import type { CanvasArtboard } from '../types.js'

type Grouped = ScreenItem &
  ScreenSync & {
    name?: string
    group?: string
    basedOn?: string
    row?: string
    column?: number
  }

/**
 * The artboards of `id`'s group besides it, or none when it is not in a group. The current design
 * it was made for (`basedOn`) is not one of them, even in the same group, nor is an artboard for
 * another platform.
 */
export function proposalSiblings<T extends Grouped>(artboards: readonly T[], id: string): T[] {
  const { group, basedOn, platform } = artboards.find((artboard) => artboard.id === id) ?? {}
  return group
    ? artboards.filter(
        (artboard) =>
          artboard.group === group &&
          artboard.id !== id &&
          artboard.id !== basedOn &&
          (!platform || !artboard.platform || artboard.platform === platform),
      )
    : []
}

/** The current design `id` is a proposal for, while it is on the canvas. */
export function currentOfProposal<T extends Grouped>(
  artboards: readonly T[],
  id: string,
): T | undefined {
  const basedOn = artboards.find((artboard) => artboard.id === id)?.basedOn
  return basedOn ? artboards.find((artboard) => artboard.id === basedOn) : undefined
}

export type KeepOptions = {
  /** The kept proposal takes the place of the current design, which goes too. Default `false`. */
  replaceCurrent?: boolean
}

/** What a keep removed, with each artboard's place, to put them back. */
export type KeptProposal<T extends Grouped = CanvasArtboard> = {
  kept: T
  removed: { artboard: T; index: number }[]
  /** The current design, when the kept one replaced it (it is in `removed` too). */
  replaced?: T
  /** Where the kept one was, when it took the current design's place in a screen. */
  from?: number
}

/**
 * Keeps `id` and drops the rest of its group from a list of artboards (a host that holds them in
 * memory); `undefined` when `id` has no siblings. The choice is made, so the kept one loses its
 * `basedOn`. Pair with {@link restoreProposals} for undo.
 */
export function keepProposal<T extends Grouped>(
  artboards: readonly T[],
  id: string,
  options: KeepOptions = {},
): { artboards: T[]; result: KeptProposal<T> } | undefined {
  const kept = artboards.find((artboard) => artboard.id === id)
  const others = new Set(proposalSiblings(artboards, id))
  if (!kept || !others.size) return undefined
  const replaced = options.replaceCurrent ? currentOfProposal(artboards, id) : undefined
  if (replaced) others.add(replaced)
  const removed = artboards.flatMap((artboard, index) =>
    others.has(artboard) ? [{ artboard, index }] : [],
  )
  const { basedOn: _basedOn, ...rest } = kept
  const settled = (kept.basedOn ? rest : kept) as T
  if (replaced?.screen) {
    const left = artboards.filter((artboard) => artboard === replaced || !others.has(artboard))
    return {
      artboards: takeScreenPlace(left, settled, replaced),
      result: { kept, removed, replaced, from: artboards.indexOf(kept) },
    }
  }
  return {
    artboards: artboards
      .filter((artboard) => !others.has(artboard))
      .map((artboard) => (artboard === kept ? settled : artboard)),
    result: { kept, removed, ...(replaced ? { replaced } : {}) },
  }
}

/** Puts back what {@link keepProposal} removed, at their places, skipping ids already there. */
export function restoreProposals<T extends Grouped>(
  artboards: readonly T[],
  result: KeptProposal<T>,
): T[] {
  const { kept, from } = result
  if (from !== undefined) {
    // It leaves the screen and goes back among the others, which return with it.
    return restoreProposals(
      artboards.filter((artboard) => artboard.id !== kept.id),
      {
        kept,
        removed: [
          ...result.removed,
          ...(artboards.some((artboard) => artboard.id === kept.id)
            ? [{ artboard: kept, index: from }]
            : []),
        ],
      },
    )
  }
  const next = artboards.map((artboard) =>
    artboard.id === kept.id && kept.basedOn && !artboard.basedOn
      ? { ...artboard, basedOn: kept.basedOn }
      : artboard,
  )
  const ids = new Set(next.map((artboard) => artboard.id))
  for (const { artboard, index } of [...result.removed].sort((a, b) => a.index - b.index)) {
    if (ids.has(artboard.id)) continue
    next.splice(Math.min(index, next.length), 0, artboard)
    ids.add(artboard.id)
  }
  return next
}

/** The proposal a person is about to keep, for {@link KeepProposalDialog}. */
export type KeepRequest = {
  id: string
  name: string
  group: string
  /** Names of the artboards that go. */
  others: string[]
  /** Name of the current design it was made for: the dialog offers to delete it too. */
  current?: string
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match)

/** Asks before keeping one proposal and deleting the others of its group. */
export function KeepProposalDialog({
  editor,
  request,
  onCancel,
  onConfirm,
}: {
  editor: CanvasEditor
  request: KeepRequest
  onCancel: () => void
  onConfirm: (options: KeepOptions) => void
}) {
  const t = editor.copy.proposals
  const confirm = useRef<HTMLButtonElement>(null)
  const [replaceCurrent, setReplaceCurrent] = useState(false)
  useEffect(() => {
    confirm.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])
  const values = {
    artboard: request.name,
    group: request.group,
    others: request.others.join(', '),
    current: request.current ?? '',
  }
  const text = replaceCurrent ? t.textReplace : request.others.length === 1 ? t.textOne : t.textMany
  return (
    <div
      className="c4a-root c4a-keep-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div aria-label={t.dialogLabel} aria-modal="true" className="c4a-keep-dialog" role="dialog">
        <p className="c4a-popover-title">{fill(t.title, values)}</p>
        <p className="c4a-keep-text">{fill(text, values)}</p>
        {request.current ? (
          <label className="c4a-keep-current">
            <input
              checked={replaceCurrent}
              onChange={(event) => setReplaceCurrent(event.target.checked)}
              type="checkbox"
            />
            {fill(t.replaceCurrent, values)}
          </label>
        ) : null}
        <div className="c4a-keep-buttons">
          <button className="c4a-button" onClick={onCancel} type="button">
            {t.cancel}
          </button>
          <button
            className="c4a-button c4a-button-primary"
            onClick={() => onConfirm({ replaceCurrent })}
            ref={confirm}
            type="button"
          >
            {t.keep}
          </button>
        </div>
      </div>
    </div>
  )
}

export type KeepProposalOptions = {
  editor: CanvasEditor
  /** The artboards shown, with their `group`. */
  artboards: readonly Grouped[]
  /**
   * Keeps `id` and deletes `others` (the host's store, or {@link keepProposal} on its state).
   * With `options.replaceCurrent` the current design goes too (it is not in `others`).
   * Resolve an undo to offer it ({@link KeepProposalState.undo}); throw to leave things as they are.
   */
  onKeep: (
    id: string,
    others: string[],
    options: KeepOptions,
  ) => Promise<(() => void | Promise<void>) | undefined> | (() => void) | undefined
}

export type KeepProposalState = {
  /** Whether `id` is a proposal with siblings to drop. */
  canKeep: (id: string) => boolean
  /** Opens the confirmation for `id`. */
  ask: (id: string) => void
  /** The confirmation while it is open: render it next to the canvas. */
  dialog: ReactNode
  /** The last keep, while it can be undone: what stayed, what went, and the undo. */
  last?: { kept: string; removed: string[]; undo: () => Promise<void> }
  /** A keep is being saved. */
  busy: boolean
}

/** "Keep this" for an editor: the confirmation, the keep and its undo. */
export function useKeepProposal({
  editor,
  artboards,
  onKeep,
}: KeepProposalOptions): KeepProposalState {
  const [request, setRequest] = useState<KeepRequest>()
  const [last, setLast] = useState<KeepProposalState['last']>()
  const [busy, setBusy] = useState(false)
  const list = useRef(artboards)
  list.current = artboards
  const keepRef = useRef(onKeep)
  keepRef.current = onKeep

  const canKeep = useCallback(
    (id: string) => proposalSiblings(artboards, id).length > 0,
    [artboards],
  )
  const ask = useCallback((id: string) => {
    const artboard = list.current.find((entry) => entry.id === id)
    const others = proposalSiblings(list.current, id)
    if (!artboard?.group || !others.length) return
    const current = currentOfProposal(list.current, id)
    setRequest({
      id,
      name: artboard.name ?? id,
      group: artboard.group,
      others: others.map((other) => other.name ?? other.id),
      ...(current ? { current: current.name ?? current.id } : {}),
    })
  }, [])
  const cancel = useCallback(() => setRequest(undefined), [])
  const confirm = useCallback(
    async (options: KeepOptions) => {
      if (!request) return
      setRequest(undefined)
      const others = proposalSiblings(list.current, request.id).map((other) => other.id)
      const current = options.replaceCurrent
        ? currentOfProposal(list.current, request.id)?.id
        : undefined
      setBusy(true)
      try {
        const undo = await keepRef.current(request.id, others, options)
        setLast(
          undo
            ? {
                kept: request.id,
                removed: current ? [...others, current] : others,
                undo: async () => {
                  setLast(undefined)
                  await undo()
                },
              }
            : undefined,
        )
      } finally {
        setBusy(false)
      }
    },
    [request],
  )

  const dialog = request ? (
    <KeepProposalDialog
      editor={editor}
      onCancel={cancel}
      onConfirm={(options) => void confirm(options)}
      request={request}
    />
  ) : null
  return last ? { canKeep, ask, dialog, last, busy } : { canKeep, ask, dialog, busy }
}

/** The "Keep this" header action of a proposal (`renderArtboardActions`); nothing for others. */
export function KeepProposalButton({
  editor,
  state,
  artboardId,
}: {
  editor: CanvasEditor
  state: KeepProposalState
  artboardId: string
}) {
  if (!state.canKeep(artboardId)) return null
  const t = editor.copy.proposals
  return (
    <button
      aria-label={t.keep}
      className="c4a-keep-button"
      data-keep
      disabled={state.busy}
      onClick={() => state.ask(artboardId)}
      title={t.keepTitle}
      type="button"
    >
      <CheckIcon className="c4a-action-icon" size={14} />
      <span className="c4a-action-label">{t.keep}</span>
    </button>
  )
}
