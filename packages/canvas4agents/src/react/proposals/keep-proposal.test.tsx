import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { contentVersion } from '../../agent/version.js'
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

function Harness({
  onState,
  initial = ARTBOARDS,
}: {
  onState: (state: KeepProposalState, ids: string[]) => void
  initial?: CanvasArtboard[]
}) {
  const [artboards, setArtboards] = useState(initial)
  const editor = useCanvasEditor({ artboards, copy })
  const keep = useKeepProposal({
    editor,
    artboards,
    onKeep: (id, _others, options) => {
      const done = keepProposal(artboards, id, options)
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
        onCaption={(id, caption) =>
          setArtboards((current) =>
            current.map((artboard) => (artboard.id === id ? { ...artboard, caption } : artboard)),
          )
        }
        renderArtboardActions={(id) => (
          <KeepProposalButton artboardId={id} editor={editor} state={keep} />
        )}
      />
      {keep.dialog}
    </div>
  )
}

function Versions({ artboards, calls }: { artboards: CanvasArtboard[]; calls: unknown[] }) {
  const editor = useCanvasEditor({ artboards, copy })
  return (
    <ArtboardCanvas
      editor={editor}
      onScreenSynced={(id) => calls.push(['synced', id])}
      onScreenUpdate={(targets, base) => calls.push([targets, base])}
    />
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

  const ROUND: CanvasArtboard[] = [
    { id: 'now', name: 'Orders', html: '<h1>0</h1>', group: 'Orders' },
    { id: 'a', name: 'A', html: 'a', group: 'Orders', basedOn: 'now', caption: 'Shorter rows.' },
    { id: 'b', name: 'B', html: 'b', group: 'Orders', basedOn: 'now' },
  ]

  test('marks the current design, and deletes it only when the box is checked', async () => {
    let state: KeepProposalState | undefined
    let ids: string[] = []
    await act(async () => {
      root.render(
        <Harness
          initial={ROUND}
          onState={(next, list) => {
            state = next
            ids = list
          }}
        />,
      )
    })
    const tags = [...container.querySelectorAll('.c4a-artboard-tag')]
    expect(
      tags.map((tag) => tag.closest('[data-artboard-id]')?.getAttribute('data-artboard-id')),
    ).toEqual(['now'])

    const keep = async (check: boolean) => {
      await act(async () => state?.ask('a'))
      const box = container.querySelector<HTMLInputElement>('[role="dialog"] input')
      expect(box?.checked).toBe(false)
      if (check) await act(async () => box?.click())
      const dialog = container.querySelector('[role="dialog"]')
      const text = dialog?.textContent
      const button = [...(dialog?.querySelectorAll('button') ?? [])].at(-1)
      await act(async () => button?.click())
      return text
    }
    expect(await keep(false)).toContain('The other proposal (B) is deleted')
    expect(ids).toEqual(['now', 'a'])
    expect(container.querySelector('.c4a-artboard-tag')).toBeNull()
    await act(async () => state?.last?.undo())
    expect(ids).toEqual(['now', 'a', 'b'])
    expect(container.querySelectorAll('.c4a-artboard-tag')).toHaveLength(1)

    expect(await keep(true)).toContain('B and the current design (Orders) are deleted')
    expect(ids).toEqual(['a'])
    await act(async () => state?.last?.undo())
    expect(ids).toEqual(['now', 'a', 'b'])
  })

  test('a caption is edited in place; Escape leaves it', async () => {
    await act(async () => root.render(<Harness initial={ROUND} onState={() => {}} />))
    const caption = () => container.querySelector<HTMLElement>('.c4a-artboard-caption')
    const edit = async (text: string, key: string) => {
      await act(async () => {
        caption()?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      })
      const field = container.querySelector('textarea') as HTMLTextAreaElement
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
      await act(async () => {
        set?.call(field, text)
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => {
        field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      })
    }
    await edit('Never', 'Escape')
    expect(caption()?.textContent).toBe('Shorter rows.')
    await edit('Rows  closer', 'Enter')
    expect(caption()?.textContent).toBe('Rows closer')
    await edit('', 'Enter')
    expect(caption()).toBeNull()
  })

  test('a proposal for iOS never deletes Android, and takes its place in the screen', () => {
    const screen = { screen: 'Orders', synced: 'v' }
    const list: CanvasArtboard[] = [
      { id: 'ios', name: 'iOS', html: '1', group: 'Orders', platform: 'ios', ...screen },
      { id: 'and', name: 'Android', html: '2', group: 'Orders', platform: 'android', ...screen },
      { id: 'a', name: 'A', html: 'a', group: 'Orders', platform: 'ios', basedOn: 'ios', row: 'P' },
      { id: 'b', name: 'B', html: 'b', group: 'Orders', platform: 'ios', basedOn: 'ios', row: 'P' },
    ]
    expect(proposalSiblings(list, 'a').map((a) => a.id)).toEqual(['b'])
    const done = keepProposal(list, 'a', { replaceCurrent: true })
    if (!done) throw new Error('nothing kept')
    expect(done.artboards.map((a) => [a.id, a.screen, a.row])).toEqual([
      ['a', 'Orders', undefined],
      ['and', 'Orders', undefined],
    ])
    expect(restoreProposals(done.artboards, done.result)).toEqual(list)
  })

  test('the screen says which versions are behind, and what to do about it', async () => {
    const synced = contentVersion('same')
    const list: CanvasArtboard[] = [
      { id: 'ios', name: 'x', html: 'new', platform: 'ios', screen: 'Orders', synced },
      { id: 'and', name: 'y', html: 'same', platform: 'android', screen: 'Orders', synced },
    ]
    const calls: unknown[] = []
    const bar = () => container.querySelector('.c4a-screen-bar')?.textContent
    await act(async () => root.render(<Versions artboards={list} calls={calls} />))
    expect(bar()).toBe('OrdersiOS changed after AndroidUpdate Android')
    const pick = async (index: number) => {
      await act(async () =>
        container.querySelector<HTMLButtonElement>('.c4a-screen-bar .c4a-keep-button')?.click(),
      )
      await act(async () =>
        document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[index]?.click(),
      )
    }
    await pick(0)
    await pick(1)
    expect(calls).toEqual([
      [['and'], 'ios'],
      ['synced', 'ios'],
    ])
    await act(async () =>
      root.render(
        <Versions artboards={list.map((item) => ({ ...item, html: 'same' }))} calls={calls} />,
      ),
    )
    expect(bar()).toBe('Orders')

    // With more versions: all of them, or one; the ones behind have a dot.
    const three: CanvasArtboard[] = [
      ...list,
      { id: 'web', name: 'z', html: 'same', platform: 'web', screen: 'Orders', synced },
    ]
    await act(async () => root.render(<Versions artboards={three} calls={calls} />))
    expect(bar()).toBe('OrdersiOS changed: 2 versions are behindUpdate')
    const dots = [...container.querySelectorAll('.c4a-artboard .c4a-behind-dot')]
    expect(
      dots.map((dot) => dot.closest<HTMLElement>('[data-artboard-id]')?.dataset.artboardId),
    ).toEqual(['and', 'web'])
    calls.length = 0
    await pick(0)
    await pick(2)
    expect(calls).toEqual([
      [['and', 'web'], 'ios'],
      [['web'], 'ios'],
    ])
    // Two that changed: the base is chosen, and every other one follows it.
    const both = three.map((item) => (item.id === 'web' ? { ...item, html: 'mine' } : item))
    await act(async () => root.render(<Versions artboards={both} calls={calls} />))
    expect(bar()).toBe('Orders2 versions changedChoose the base')
    calls.length = 0
    await pick(1)
    expect(calls).toEqual([[['ios', 'and'], 'web']])
  })
})
