/// <reference types="node" />
import { spawn } from 'node:child_process'
import path from 'node:path'

/** The program that opens a file or shows it in its folder, and its arguments. */
export type OpenerCommand = {
  command: string
  args: string[]
  /** Passed as written (`windowsVerbatimArguments`): Windows only, explorer reads its own line. */
  verbatim?: boolean
}

/**
 * How {@link openOnThisMachine} opens `file` (an absolute path) or shows it in its folder: `open`
 * (`-R` to reveal) on macOS, `explorer.exe` on Windows, `xdg-open` elsewhere (on the folder, to
 * reveal). No shell runs, and a path never reads as an option.
 */
export function openerCommand(
  file: string,
  how: 'open' | 'reveal',
  platform: NodeJS.Platform = process.platform,
): OpenerCommand {
  if (platform === 'win32') {
    // explorer.exe parses its own command line, not as programs usually do: Node's quoting of
    // `/select,C:\a b\c.png` as one quoted argument opens Documents instead. It wants the switch
    // bare and the path in quotes (commas inside them too), written as is. Windows names never
    // hold `"`.
    if (!path.win32.isAbsolute(file) || file.includes('"')) {
      throw new Error(`Cannot open "${file}": not an absolute Windows path.`)
    }
    const quoted = `"${file}"`
    return {
      command: 'explorer.exe',
      args: [how === 'reveal' ? `/select,${quoted}` : quoted],
      verbatim: true,
    }
  }
  if (!path.posix.isAbsolute(file)) throw new Error(`Cannot open "${file}": not an absolute path.`)
  if (platform === 'darwin') {
    return { command: 'open', args: how === 'reveal' ? ['-R', '--', file] : ['--', file] }
  }
  // xdg-open takes exactly one argument and no `--`; an absolute path never starts with `-`.
  return { command: 'xdg-open', args: [how === 'reveal' ? path.posix.dirname(file) : file] }
}

/**
 * Opens a file in its default app, or shows it in its folder, with the system's opener (found on
 * `PATH`, {@link openerCommand}). Resolves once the opener started; rejects when there is none.
 */
export function openOnThisMachine(file: string, how: 'open' | 'reveal'): Promise<void> {
  const { command, args, verbatim } = openerCommand(file, how)
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      ...(verbatim ? { windowsVerbatimArguments: true } : {}),
    })
    child.once('error', (error: NodeJS.ErrnoException) => {
      reject(
        error.code === 'ENOENT' ? new Error(`No ${command} on this machine to open files.`) : error,
      )
    })
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}
