// A screen in several versions, one per platform: the artboards with the same `screen` (its name).
// They are one block on the canvas and move together. Each keeps the version it had when they last
// agreed (`synced`) and which changes of the others it already has (`matches`), so a change in one
// shows which are behind, and bringing one up to date leaves the others marked.

export const PLATFORMS = ['ios', 'android', 'web', 'macos', 'windows', 'linux'] as const
export type Platform = (typeof PLATFORMS)[number]

/** How people read a platform. */
export const PLATFORM_NAMES: Record<Platform, string> = {
  ios: 'iOS',
  android: 'Android',
  web: 'Web',
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
}

export const isPlatform = (value: unknown): value is Platform =>
  PLATFORMS.includes(value as Platform)

/** A phone's screen; the others are windows on a computer. */
export const isPhone = (platform: Platform) => platform === 'ios' || platform === 'android'

/** What grouping by screen needs of an artboard. */
export interface ScreenItem {
  readonly id: string
  readonly platform?: Platform
  /** The screen's name, shared by its versions. */
  readonly screen?: string
}

export type Screen<T> = { readonly name: string; readonly members: readonly T[] }

/**
 * The screens of a list that have two versions or more (one artboard per platform), members in
 * the list's order.
 */
export function screensOf<T extends ScreenItem>(items: readonly T[]): Screen<T>[] {
  const byName = new Map<string, T[]>()
  for (const item of items) {
    if (!item.screen || !item.platform) continue
    const members = byName.get(item.screen) ?? []
    if (!members.some((member) => member.platform === item.platform)) members.push(item)
    byName.set(item.screen, members)
  }
  return [...byName].flatMap(([name, members]) => (members.length > 1 ? [{ name, members }] : []))
}

/** The screen `id` is a version of, while it has another one. */
export function screenOf<T extends ScreenItem>(
  items: readonly T[],
  id: string,
): Screen<T> | undefined {
  return screensOf(items).find(({ members }) => members.some((member) => member.id === id))
}

/** What an artboard records about agreeing with the other versions of its screen. */
export type ScreenSync = {
  /** The version it had when they last agreed; another one: it changed since. */
  readonly synced?: string
  /** The changed artboards it is up to date with, by id: the version it matches. */
  readonly matches?: Readonly<Record<string, string>>
}

export type ScreenVersion = ScreenSync & { readonly id: string; readonly version: string }

export type ScreenStatus = {
  /** The ones that changed and that some other does not match yet. */
  readonly changed: readonly string[]
  /** The ones without some change of another. With two or more `changed`, some are in both. */
  readonly behind: readonly string[]
}

const hasChanged = (item: ScreenVersion) =>
  item.synced !== undefined && item.synced !== item.version
const lacks = (item: ScreenVersion, other: ScreenVersion) =>
  item.id !== other.id && hasChanged(other) && item.matches?.[other.id] !== other.version

/** Which versions of a screen are behind. Any change counts: only a person knows if it matters. */
export function screenStatus(members: readonly ScreenVersion[]): ScreenStatus {
  return {
    changed: members
      .filter((other) => members.some((item) => lacks(item, other)))
      .map((item) => item.id),
    behind: members.filter((item) => members.some((other) => lacks(item, other))).map((m) => m.id),
  }
}

/**
 * What each version records once `ids` are up to date with the others as they are now (all of
 * them: the screen agrees as it is). A version alone in having changed keeps its change open, for
 * the ones that still lack it.
 */
export function syncScreen(
  members: readonly ScreenVersion[],
  ids: readonly string[],
): Map<string, ScreenSync> {
  if (members.every((member) => ids.includes(member.id))) {
    return new Map(members.map(({ id, version }) => [id, { synced: version }]))
  }
  const next = members.map((item): ScreenVersion => {
    if (!ids.includes(item.id)) return item
    const others = members.filter((other) => other.id !== item.id && hasChanged(other))
    if (hasChanged(item) && !others.length) return item
    return {
      id: item.id,
      version: item.version,
      synced: item.version,
      matches: Object.fromEntries(others.map((other) => [other.id, other.version])),
    }
  })
  // A change every other version has is over.
  const open = next.filter((other) => next.some((item) => lacks(item, other)))
  return new Map(
    next.map((item) => {
      const matches = Object.fromEntries(
        Object.entries(item.matches ?? {}).filter(([id]) => open.some((other) => other.id === id)),
      )
      const synced = open.includes(item) ? item.synced : (item.synced ?? '') && item.version
      return [
        item.id,
        {
          ...(synced ? { synced } : {}),
          ...(Object.keys(matches).length ? { matches } : {}),
        },
      ]
    }),
  )
}

/** `item` with what it records now, in place of what it did. */
export function withSync<T extends ScreenSync>(item: T, sync: ScreenSync): T {
  const { synced: _synced, matches: _matches, ...rest } = item
  return { ...rest, ...sync } as T
}

/**
 * The list with `kept` in the place of the current design it replaces: its place in the layout,
 * its platform and its screen, where the other versions then show as behind.
 */
export function takeScreenPlace<
  T extends ScreenItem & ScreenSync & { readonly row?: string; readonly column?: number },
>(items: readonly T[], kept: T, current: T): T[] {
  const { row: _row, column: _column, ...rest } = kept
  const placed = {
    ...rest,
    screen: current.screen,
    platform: current.platform,
    ...(current.synced ? { synced: current.synced } : {}),
    ...(current.matches ? { matches: current.matches } : {}),
    ...(current.row ? { row: current.row } : {}),
    ...(current.column ? { column: current.column } : {}),
  } as T
  return items.flatMap((item) =>
    item.id === kept.id ? [] : item.id === current.id ? [placed] : [item],
  )
}
