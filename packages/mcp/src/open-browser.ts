import { spawn } from 'node:child_process'

/** The command that opens `url` in the default browser on `platform`. */
export function browserCommand(
  url: string,
  platform: NodeJS.Platform = process.platform,
): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: [url] }
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '""', url] }
  return { command: 'xdg-open', args: [url] }
}

/** Opens `url` in the default browser; false when the command could not start. */
export function openBrowser(url: string): Promise<boolean> {
  const { command, args } = browserCommand(url)
  return new Promise((resolve) => {
    try {
      const child = spawn(command, args, { detached: true, stdio: 'ignore' })
      child.once('error', () => resolve(false))
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch {
      resolve(false)
    }
  })
}

/**
 * Opens the editor in the browser when the agent needs it and no editor is connected: at most once
 * every `quietMs`, so a burst of calls (or an editor still loading) opens one tab.
 */
export function editorOpener(options: {
  connected: () => boolean
  open: (url: string) => Promise<boolean>
  quietMs?: number
  now?: () => number
}): (url: string) => Promise<boolean> {
  const quietMs = options.quietMs ?? 30_000
  const now = options.now ?? Date.now
  let last = Number.NEGATIVE_INFINITY
  return async (url) => {
    if (options.connected() || now() - last < quietMs) return false
    last = now()
    return options.open(url)
  }
}
