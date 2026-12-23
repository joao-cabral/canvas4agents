// The device around an artboard drawn for a platform: a phone's body, or a window's title bar. It
// is only the canvas's: the page's HTML, its captures and its exports do not have it. In page px,
// so it grows with the artboard.
import { isPhone, type Platform } from '../../agent/screens.js'

/** The phone's body around its screen, in page px. */
export const DEVICE_SIDE = 12
const SCREEN_RADIUS: Partial<Record<Platform, number>> = { ios: 48, android: 30 }
const WINDOW_RADIUS = 10

/** How far the device goes above the page, in page px. */
export function deviceTop(platform: Platform): number {
  return isPhone(platform) ? DEVICE_SIDE : platform === 'web' ? 44 : 36
}

/** The corners of the page in its device. */
export function pageRadius(platform: Platform): string {
  const screen = SCREEN_RADIUS[platform]
  if (screen) return `${screen}px`
  // GTK windows round their top corners only.
  return platform === 'linux' ? '0' : `0 0 ${WINDOW_RADIUS}px ${WINDOW_RADIUS}px`
}

/** What lies behind the page: the body of the phone, or the window's bar with `title`. */
export function DeviceBody({ platform, title }: { platform: Platform; title: string }) {
  if (isPhone(platform)) {
    return (
      <div
        aria-hidden
        className="c4a-device c4a-device-phone"
        data-platform={platform}
        style={{
          inset: -DEVICE_SIDE,
          borderRadius: (SCREEN_RADIUS[platform] ?? 0) + DEVICE_SIDE,
        }}
      >
        <i data-key="up" />
        <i data-key="down" />
        <i data-key="power" />
      </div>
    )
  }
  const bottom = platform === 'linux' ? 0 : WINDOW_RADIUS
  return (
    <div
      aria-hidden
      className="c4a-device c4a-device-window"
      data-platform={platform}
      style={{
        inset: `${-deviceTop(platform)}px 0 0`,
        borderRadius: `${WINDOW_RADIUS}px ${WINDOW_RADIUS}px ${bottom}px ${bottom}px`,
      }}
    >
      <div className="c4a-device-bar" style={{ height: deviceTop(platform) }}>
        {platform === 'macos' ? (
          <span className="c4a-device-lights">
            <i />
            <i />
            <i />
          </span>
        ) : null}
        {platform === 'web' ? (
          <svg aria-hidden height="16" viewBox="0 0 44 16" width="44">
            <path d="M13 8H3m4-4L3 8l4 4M31 8h10m-4-4 4 4-4 4" />
          </svg>
        ) : null}
        <span className="c4a-device-title">{title}</span>
        {platform === 'windows' ? (
          <svg aria-hidden height="36" viewBox="0 0 138 36" width="138">
            <path d="M18 18h10M64.500 13.500h9v9h-9zM110 13l10 10m0-10-10 10" />
          </svg>
        ) : null}
        {platform === 'linux' ? (
          <span className="c4a-device-close">
            <svg aria-hidden height="22" viewBox="0 0 22 22" width="22">
              <path d="m7.500 7.500 7 7m0-7-7 7" />
            </svg>
          </span>
        ) : null}
      </div>
    </div>
  )
}

/** What lies over the page: the phone's camera. */
export function DeviceCamera({ platform }: { platform: Platform }) {
  return isPhone(platform) ? (
    <div aria-hidden className="c4a-device-camera" data-platform={platform} />
  ) : null
}
