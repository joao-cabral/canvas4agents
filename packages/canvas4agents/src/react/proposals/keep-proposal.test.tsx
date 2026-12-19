import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { ArtboardCanvas } from '../canvas/artboard-canvas.js'
import { useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import type { CanvasArtboard } from '../types.js'
import {
  KeepProposalButton,
  type KeepProposalState,
  keepProposal,
  proposalSiblings,
  restoreProposals,
  useKeepProposal,
} from './keep-proposal.js'

// Picking one of an agent's proposals deletes the others: only the same group may go, the person
// must confirm first, and the undo must put every artboard back where it was.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const copy = createCanvasCopy('en')
const ARTBOARDS: CanvasArtboard[] = [
  { id: 'home', name: 'Home', html: '<h1>Home</h1>' },
  { id: 'a', name: 'Proposal A', html: '<h1>A</h1>', group: 'Pricing' },
  { id: 'other', name: 'Other', html: '<h1>O</h1>', group: 'Hero' },
  { id: 'b', name: 'Proposal B', html: '<h1>B</h1>', group: 'Pricing' },
  { id: 'c', name: 'Proposal C', html: '<h1>C</h1>', group: 'Pricing' },
]

describe('keepProposal', () => {
  test('drops only the rest of the group, and restore puts them back in place', () => {
    expect(proposalSiblings(ARTBOARDS, 'a').map((a) => a.id)).toEqual(['b', 'c'])
    expect(proposalSiblings(ARTBOARDS, 'home')).toEqual([])
    expect(proposalSiblings(ARTBOARDS, 'other')).toEqual([])
    expect(keepProposal(ARTBOARDS, 'other')).toBeUndefined()

    const done = keepProposal(ARTBOARDS, 'b')
    if (!done) throw new Error('nothing kept')
    expect(done.artboards.map((a) => a.id)).toEqual(['home', 'other', 'b'])
    expect(done.result.removed.map((r) => r.artboard.id)).toEqual(['a', 'c'])

    const back = restoreProposals(done.artboards, done.result)
    expect(back.map((a) => a.id)).toEqual(ARTBOARDS.map((a) => a.id))
    // Twice does nothing more.
    expect(restoreProposals(back, done.result).map((a) => a.id)).toEqual(ARTBOARDS.map((a) => a.id))
  })
})

function Harness({ onState }: { onState: (state: KeepProposalState, ids: string[]) => void }) {
  const [artboards, setArtboards] = useState(ARTBOARDS)
  const editor = useCanvasEditor({ artboards, copy })
  const keep = useKeepProposal({
    editor,
    artboards,
    onKeep: (id) => {
      const done = keepProposal(artboards, id)
      if (!done) return undefined
      setArtboards(done.artboards)
      return () => setArtboards((current) => restoreProposals(current, done.result))
    },
  })
  onState(
    keep,
    artboards.map((a) => a.id),
  )
  return (
    <div style={{ position: 'relative' }}>
      <ArtboardCanvas
        editor={editor}
        renderArtboardActions={(id) => (
          <KeepProposalButton artboardId={id} editor={editor} state={keep} />
        )}
      />
      {keep.dialog}
    </div>
  )
}

describe('useKeepProposal', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test('asks, keeps one proposal, and undoes', async () => {
    let state: KeepProposalState | undefined
    let ids: string[] = []
    await act(async () => {
      root.render(
        <Harness
          onState={(next, list) => {
            state = next
            ids = list
          }}
        />,
      )
    })
    const buttons = [...container.querySelectorAll<HTMLButtonElement>('[data-keep]')]
    // Only the three Pricing proposals get the action: "Other" is alone in its group.
    expect(buttons).toHaveLength(3)
    expect(buttons[0]?.textContent).toBe('Keep this')

    await act(async () => buttons[1]?.click())
    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog?.textContent).toContain('Keep Proposal B of Pricing?')
    expect(dialog?.textContent).toContain('(Proposal A, Proposal C) are deleted')

    // Escape cancels.
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(ids).toHaveLength(5)

    await act(async () => buttons[1]?.click())
    const confirm = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
    ].find((button) => button.textContent === 'Keep this')
    await act(async () => confirm?.click())
    expect(ids).toEqual(['home', 'other', 'b'])
    expect(state?.last).toMatchObject({ kept: 'b', removed: ['a', 'c'] })
    expect(container.querySelectorAll('[data-keep]')).toHaveLength(0)

    await act(async () => state?.last?.undo())
    expect(ids).toEqual(ARTBOARDS.map((a) => a.id))
    expect(state?.last).toBeUndefined()
  })
})
