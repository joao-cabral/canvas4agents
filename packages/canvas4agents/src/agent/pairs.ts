// A screen in two versions, one per platform: the iOS and the Android artboard with the same
// `pair` (the screen's name). They sit side by side and move together, and each keeps the version
// it had when the two last agreed (`synced`), so a change in one shows the other is behind.

export const PLATFORMS = ['ios', 'android'] as const
export type Platform = (typeof PLATFORMS)[number]

/** How people read a platform. */
export const PLATFORM_NAMES: Record<Platform, string> = { ios: 'iOS', android: 'Android' }

export const isPlatform = (value: unknown): value is Platform =>
  PLATFORMS.includes(value as Platform)

/** What pairing needs of an artboard. */
export interface PairItem {
  readonly id: string
  readonly platform?: Platform
  /** The screen's name, shared by its two versions. */
  readonly pair?: string
}

export type Pair<T> = { readonly name: string; readonly members: readonly [T, T] }

/** The complete pairs of a list (one artboard of each platform), members in the list's order. */
export function pairsOf<T extends PairItem>(items: readonly T[]): Pair<T>[] {
  const byName = new Map<string, T[]>()
  for (const item of items) {
    if (!item.pair || !item.platform) continue
    const members = byName.get(item.pair) ?? []
    if (!members.some((member) => member.platform === item.platform)) members.push(item)
    byName.set(item.pair, members)
  }
  return [...byName].flatMap(([name, members]) =>
    members.length === 2 ? [{ name, members: members as unknown as [T, T] }] : [],
  )
}

/** The other version of `id`, while both are there. */
export function pairMate<T extends PairItem>(items: readonly T[], id: string): T | undefined {
  const pair = pairsOf(items).find(({ members }) => members.some((member) => member.id === id))
  return pair?.members.find((member) => member.id !== id)
}

/** An artboard's version now, and the one it had when its pair last agreed. */
export type PairVersion = {
  readonly id: string
  readonly version: string
  readonly synced?: string
}

export type PairStatus =
  | { readonly state: 'synced' }
  /** Only the other one changed: `behind` is the id of the one to update. */
  | { readonly state: 'behind'; readonly behind: string }
  | { readonly state: 'both' }

/** Whether the two versions still agree. Any change counts: only a person knows if it matters. */
export function pairStatus(a: PairVersion, b: PairVersion): PairStatus {
  const changed = (item: PairVersion) => item.synced !== undefined && item.synced !== item.version
  if (changed(a) && changed(b)) return { state: 'both' }
  if (changed(a)) return { state: 'behind', behind: b.id }
  if (changed(b)) return { state: 'behind', behind: a.id }
  return { state: 'synced' }
}

/**
 * The list with `kept` in the place of the current design it replaces: its place in the layout,
 * its platform and its pair, where the other version then shows as behind.
 */
export function takePairPlace<
  T extends PairItem & {
    readonly synced?: string
    readonly row?: string
    readonly column?: number
  },
>(items: readonly T[], kept: T, current: T): T[] {
  const { row: _row, column: _column, ...rest } = kept
  const placed = {
    ...rest,
    pair: current.pair,
    platform: current.platform,
    ...(current.synced ? { synced: current.synced } : {}),
    ...(current.row ? { row: current.row } : {}),
    ...(current.column ? { column: current.column } : {}),
  } as T
  return items.flatMap((item) =>
    item.id === kept.id ? [] : item.id === current.id ? [placed] : [item],
  )
}
