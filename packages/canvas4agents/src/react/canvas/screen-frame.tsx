import type { PointerEvent as ReactPointerEvent } from 'react'
import { PLATFORM_NAMES, type Platform, type ScreenStatus } from '../../agent/screens.js'
import type { CanvasCopy } from '../i18n/index.js'
import { MenuItem, MenuLabel, Popover, usePopover } from '../popover.js'

/** Screen px the frame's title bar takes above the artboards' own headers. */
export const SCREEN_BAR = 40
/** Room between the frame and its artboards: screen px, at most what leaves the next column free. */
const PAD = 16
const PAD_WORLD = 28

export type ScreenFrameProps = {
  copy: CanvasCopy['screens']
  name: string
  members: readonly { id: string; platform: Platform }[]
  /** The artboards together, with their devices, in world px. */
  box: { left: number; top: number; width: number; height: number }
  /** Screen px of the artboards' headers, under the bar. */
  headerSpace: number
  zoom: number
  status: ScreenStatus
  /** The artboards the agent is bringing up to date. */
  updating?: readonly string[] | undefined
  /** Asks the agent to bring `targets` up to date with `base`. Absent: no such entries. */
  onUpdate?: ((targets: string[], base: string) => void) | undefined
  /** Says the versions agree as they are. Without it and `onUpdate`, the notice has no button. */
  onSynced?: ((id: string) => void) | undefined
  onSelect: (id: string) => void
  onNamePointerDown?:
    | ((event: ReactPointerEvent<HTMLButtonElement>, id: string) => void)
    | undefined
  moving?: boolean
}

export const fillCopy = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => String(values[key] ?? match))

/**
 * The frame around the versions of a screen: its name, and a notice when some are behind another
 * that changed, with what to do about it. It lies under the artboards.
 */
export function ScreenFrame({
  copy: t,
  name,
  members,
  box,
  headerSpace,
  zoom,
  status,
  updating = [],
  onUpdate,
  onSynced,
  onSelect,
  onNamePointerDown,
  moving = false,
}: ScreenFrameProps) {
  const menu = usePopover()
  const inverse = 1 / zoom
  const pad = Math.min(PAD * inverse, PAD_WORLD)
  const above = (headerSpace + SCREEN_BAR) * inverse
  const width = box.width + pad * 2
  const nameOf = (id: string) => {
    const platform = members.find((member) => member.id === id)?.platform
    return platform ? PLATFORM_NAMES[platform] : ''
  }
  const first = members[0]?.id ?? ''
  const { changed, behind } = status
  const base = changed[0]
  const conflict = changed.length > 1
  const busy = behind.filter((id) => updating.includes(id))
  const about = busy.length ? busy : behind
  const values = {
    base: base ? nameOf(base) : '',
    target: about[0] ? nameOf(about[0]) : '',
    count: conflict && !busy.length ? changed.length : about.length,
  }
  const notice = !base
    ? undefined
    : fillCopy(
        busy.length
          ? busy.length === 1
            ? t.updating
            : t.updatingMany
          : conflict
            ? t.conflict
            : behind.length === 1
              ? t.behind
              : t.behindMany,
        values,
      )
  const act = (run: () => void) => () => {
    menu.setOpen(false)
    run()
  }
  return (
    <section
      aria-label={name}
      className="c4a-screen"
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
        className="c4a-screen-bar"
        style={{ width: width * zoom, height: SCREEN_BAR, transform: `scale(${inverse})` }}
      >
        <button
          className="c4a-screen-name"
          data-draggable={onNamePointerDown ? '' : undefined}
          onClick={() => onSelect(first)}
          onPointerDown={onNamePointerDown ? (event) => onNamePointerDown(event, first) : undefined}
          title={name}
          type="button"
        >
          {name}
        </button>
        {notice ? (
          <span className="c4a-screen-notice" role="status" title={notice}>
            {busy.length ? null : <span aria-hidden className="c4a-behind-dot" />}
            <span className="c4a-screen-text">{notice}</span>
          </span>
        ) : null}
        {notice && base && !busy.length && (onUpdate || onSynced) ? (
          <>
            <button
              aria-expanded={menu.open}
              aria-haspopup="menu"
              className="c4a-keep-button"
              onClick={() => menu.setOpen(!menu.open)}
              ref={menu.anchor}
              type="button"
            >
              {conflict
                ? t.choose
                : behind.length === 1
                  ? fillCopy(t.update, values)
                  : t.updateMany}
            </button>
            <Popover
              align="end"
              anchor={menu.anchor}
              label={notice}
              onOpenChange={menu.setOpen}
              open={menu.open}
              role="menu"
            >
              {onUpdate && conflict ? (
                <>
                  <MenuLabel>{t.askFrom}</MenuLabel>
                  {changed.map((from) => (
                    <MenuItem
                      key={from}
                      onSelect={act(() =>
                        onUpdate(
                          behind.filter((id) => id !== from),
                          from,
                        ),
                      )}
                    >
                      {nameOf(from)}
                    </MenuItem>
                  ))}
                </>
              ) : null}
              {onUpdate && !conflict ? (
                <MenuItem onSelect={act(() => onUpdate([...behind], base))}>
                  {behind.length === 1 ? t.askUpdate : t.askUpdateAll}
                </MenuItem>
              ) : null}
              {onUpdate && !conflict && behind.length > 1
                ? behind.map((id) => (
                    <MenuItem key={id} onSelect={act(() => onUpdate([id], base))}>
                      {fillCopy(t.only, { target: nameOf(id) })}
                    </MenuItem>
                  ))
                : null}
              {onSynced ? (
                <MenuItem onSelect={act(() => onSynced(first))}>{t.fine}</MenuItem>
              ) : null}
            </Popover>
          </>
        ) : null}
      </div>
    </section>
  )
}
