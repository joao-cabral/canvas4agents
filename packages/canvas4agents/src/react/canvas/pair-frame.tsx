import type { PointerEvent as ReactPointerEvent } from 'react'
import { type PairStatus, PLATFORM_NAMES, type Platform } from '../../agent/pairs.js'
import type { CanvasCopy } from '../i18n/index.js'
import { MenuItem, MenuLabel, Popover, usePopover } from '../popover.js'

/** Screen px the frame's title bar takes above the artboards' own headers. */
export const PAIR_BAR = 40
/** Room between the frame and its artboards: screen px, at most what leaves the next column free. */
const PAD = 16
const PAD_WORLD = 28

export type PairMember = { id: string; platform: Platform }

export type PairFrameProps = {
  copy: CanvasCopy['pairs']
  name: string
  members: readonly [PairMember, PairMember]
  /** The two artboards together, in world px. */
  box: { left: number; top: number; width: number; height: number }
  /** Screen px of the artboards' headers, under the bar. */
  headerSpace: number
  zoom: number
  status: PairStatus
  /** The artboard the agent is bringing up to date. */
  updating?: string | undefined
  /** Asks the agent to bring `target` up to date with `base`. Absent: no such entry. */
  onUpdate?: ((target: string, base: string) => void) | undefined
  /** Says the two agree as they are. Absent (and without `onUpdate`): the notice has no button. */
  onSynced?: ((id: string) => void) | undefined
  onSelect: (id: string) => void
  onNamePointerDown?:
    | ((event: ReactPointerEvent<HTMLButtonElement>, id: string) => void)
    | undefined
  moving?: boolean
}

const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match)

/**
 * The frame around the iOS and Android versions of a screen: its name, and a notice when one
 * changed after the other, with what to do about it. It lies under the artboards.
 */
export function PairFrame({
  copy: t,
  name,
  members,
  box,
  headerSpace,
  zoom,
  status,
  updating,
  onUpdate,
  onSynced,
  onSelect,
  onNamePointerDown,
  moving = false,
}: PairFrameProps) {
  const menu = usePopover()
  const inverse = 1 / zoom
  const pad = Math.min(PAD * inverse, PAD_WORLD)
  const above = (headerSpace + PAIR_BAR) * inverse
  const width = box.width + pad * 2
  const nameOf = (id: string) =>
    PLATFORM_NAMES[members.find((member) => member.id === id)?.platform ?? members[0].platform]
  const otherOf = (id: string) => (members[0].id === id ? members[1] : members[0]).id
  const behind = status.state === 'behind' ? status.behind : undefined
  const busy = updating !== undefined && status.state !== 'synced'
  const notice = busy
    ? fill(t.updating, { target: nameOf(updating) })
    : behind !== undefined
      ? fill(t.behind, { target: nameOf(behind), base: nameOf(otherOf(behind)) })
      : status.state === 'both'
        ? t.both
        : undefined
  const targets = behind !== undefined ? [behind] : members.map((member) => member.id)
  const act = (run: () => void) => () => {
    menu.setOpen(false)
    run()
  }
  return (
    <section
      aria-label={name}
      className="c4a-pair"
      data-moving={moving || undefined}
      style={{
        left: box.left - pad,
        top: box.top - above,
        width,
        height: box.height + above + pad,
        borderWidth: inverse,
        borderRadius: 12 * inverse,
      }}
    >
      <div
        className="c4a-pair-bar"
        style={{ width: width * zoom, height: PAIR_BAR, transform: `scale(${inverse})` }}
      >
        <button
          className="c4a-pair-name"
          data-draggable={onNamePointerDown ? '' : undefined}
          onClick={() => onSelect(members[0].id)}
          onPointerDown={
            onNamePointerDown ? (event) => onNamePointerDown(event, members[0].id) : undefined
          }
          title={name}
          type="button"
        >
          {name}
        </button>
        {notice ? (
          <span className="c4a-pair-notice" role="status" title={notice}>
            {busy ? null : <span aria-hidden className="c4a-pair-dot" />}
            <span className="c4a-pair-text">{notice}</span>
          </span>
        ) : null}
        {notice && !busy && (onUpdate || onSynced) ? (
          <>
            <button
              aria-expanded={menu.open}
              aria-haspopup="menu"
              className="c4a-keep-button"
              onClick={() => menu.setOpen(!menu.open)}
              ref={menu.anchor}
              type="button"
            >
              {behind !== undefined ? fill(t.update, { target: nameOf(behind) }) : t.choose}
            </button>
            <Popover
              align="end"
              anchor={menu.anchor}
              label={notice}
              onOpenChange={menu.setOpen}
              open={menu.open}
              role="menu"
            >
              {onUpdate ? (
                <>
                  {behind === undefined ? <MenuLabel>{t.ask}</MenuLabel> : null}
                  {targets.map((target) => (
                    <MenuItem key={target} onSelect={act(() => onUpdate(target, otherOf(target)))}>
                      {behind === undefined
                        ? fill(t.useBase, { base: nameOf(otherOf(target)), target: nameOf(target) })
                        : t.askUpdate}
                    </MenuItem>
                  ))}
                </>
              ) : null}
              {onSynced ? (
                <MenuItem onSelect={act(() => onSynced(members[0].id))}>{t.fine}</MenuItem>
              ) : null}
            </Popover>
          </>
        ) : null}
      </div>
    </section>
  )
}
