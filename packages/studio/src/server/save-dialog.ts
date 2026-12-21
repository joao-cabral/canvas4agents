/// <reference types="node" />
// The system's own save dialog, shown by a server that runs on the person's machine: macOS's
// through `osascript` (`choose file name`), Windows's through PowerShell (`SaveFileDialog`),
// Linux's through `zenity` or `kdialog` when one is installed and there is a display. The person
// picks the folder and the name; the server writes only there. No shell runs: the name, the
// folder and the title reach the program as arguments (or, for PowerShell, environment
// variables), never inside its code.
import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import path from 'node:path'

/** What the dialog shows first. */
export type SaveDialogRequest = {
  /** The suggested file name, such as `home@2x.png`. */
  name: string
  /** The folder it opens in (absolute). */
  folder: string
  /** Its title. Default "Save the export". */
  title?: string
}

/** What the person did: chose a file (absolute path), or closed the dialog. */
export type SaveDialogChoice = { path: string } | { canceled: true }

/** The dialog's answer, or why there is none on this machine (then nothing was shown). */
export type SaveDialogAnswer = SaveDialogChoice | { unavailable: string }

/** The programs that show a save dialog. */
export type SaveDialogTool = 'osascript' | 'powershell' | 'zenity' | 'kdialog'

/** A program to run and how. */
export type SaveDialogCommand = {
  command: string
  args: string[]
  /** More environment variables (PowerShell reads the request from them). */
  env?: Record<string, string>
}

/** How a program ended. */
export type DialogOutcome = { code: number | null; stdout: string; stderr: string }

/** Runs a program without a shell and answers how it ended (tests pass a fake). */
export type DialogRunner = (command: SaveDialogCommand, timeout: number) => Promise<DialogOutcome>

/**
 * Whether each tool asks before replacing a file the person picked: macOS's, Windows's and
 * zenity's do; kdialog's may not, so a file it names that exists is not replaced.
 */
export const DIALOG_CONFIRMS_OVERWRITE: Readonly<Record<SaveDialogTool, boolean>> = {
  osascript: true,
  powershell: true,
  zenity: true,
  kdialog: false,
}

/** How long a dialog may stay open before it is closed, in ms. */
export const SAVE_DIALOG_TIMEOUT = 10 * 60_000

/** Whether `command` is an executable on `PATH`. */
export function onPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const folders = (env.PATH ?? env.Path ?? '').split(platform === 'win32' ? ';' : ':')
  const names =
    platform === 'win32' && !path.extname(command)
      ? (env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').map((ext) => command + ext.toLowerCase())
      : [command]
  for (const folder of folders) {
    if (!folder) continue
    for (const name of names) {
      try {
        accessSync(path.join(folder, name), constants.X_OK)
        return true
      } catch {}
    }
  }
  return false
}

/**
 * The tool that shows a save dialog on this machine, or why none can: a remote session (SSH)
 * has no screen of the person's; Linux needs a display and zenity or kdialog.
 */
export function saveDialogTool(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  has: (command: string) => boolean = (command) => onPath(command, env, platform),
): { tool: SaveDialogTool } | { unavailable: string } {
  if (env.SSH_CONNECTION || env.SSH_TTY) {
    return { unavailable: 'the server runs in a remote session (SSH)' }
  }
  if (platform === 'darwin') {
    return has('osascript') ? { tool: 'osascript' } : { unavailable: 'no osascript' }
  }
  if (platform === 'win32') {
    return has('powershell.exe') || has('powershell')
      ? { tool: 'powershell' }
      : { unavailable: 'no PowerShell' }
  }
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return { unavailable: 'no display' }
  if (has('zenity')) return { tool: 'zenity' }
  if (has('kdialog')) return { tool: 'kdialog' }
  return { unavailable: 'neither zenity nor kdialog is installed' }
}

/** The AppleScript: the arguments are the title, the name and the folder. */
const APPLESCRIPT = [
  'on run argv',
  // The dialog of a program started in the background opens behind the windows otherwise.
  'activate',
  'set chosen to choose file name with prompt (item 1 of argv) default name (item 2 of argv) default location (POSIX file (item 3 of argv) as alias)',
  'return POSIX path of chosen',
  'end run',
]

/** The PowerShell script: the request comes in `C4A_SAVE_*` variables. */
const POWERSHELL = [
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Windows.Forms',
  '$dialog = New-Object System.Windows.Forms.SaveFileDialog',
  '$dialog.Title = $env:C4A_SAVE_TITLE',
  '$dialog.FileName = $env:C4A_SAVE_NAME',
  '$dialog.InitialDirectory = $env:C4A_SAVE_FOLDER',
  '$dialog.Filter = $env:C4A_SAVE_FILTER',
  '$dialog.OverwritePrompt = $true',
  // An owner window on top, so the dialog is not opened behind the person's windows.
  '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }',
  "if ($dialog.ShowDialog($owner) -eq 'OK') { [Console]::Out.Write($dialog.FileName) }",
].join('; ')

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** The program and arguments that show the dialog with `tool`. */
export function saveDialogCommand(
  tool: SaveDialogTool,
  request: SaveDialogRequest,
): SaveDialogCommand {
  const title = request.title ?? 'Save the export'
  const extension = extensionOf(request.name)
  switch (tool) {
    case 'osascript':
      return {
        command: 'osascript',
        args: [...APPLESCRIPT.flatMap((line) => ['-e', line]), title, request.name, request.folder],
      }
    case 'powershell':
      return {
        command: 'powershell.exe',
        args: ['-NoProfile', '-NonInteractive', '-STA', '-Command', POWERSHELL],
        env: {
          C4A_SAVE_TITLE: title,
          C4A_SAVE_NAME: request.name,
          C4A_SAVE_FOLDER: request.folder,
          C4A_SAVE_FILTER: extension
            ? `${extension.toUpperCase()} file (*.${extension})|*.${extension}|All files (*.*)|*.*`
            : 'All files (*.*)|*.*',
        },
      }
    case 'zenity':
      return {
        command: 'zenity',
        args: [
          '--file-selection',
          '--save',
          '--confirm-overwrite',
          `--title=${title}`,
          `--filename=${path.posix.join(request.folder, request.name)}`,
        ],
      }
    case 'kdialog':
      return {
        command: 'kdialog',
        args: [
          '--title',
          title,
          '--getsavefilename',
          path.posix.join(request.folder, request.name),
        ],
      }
  }
}

/**
 * The person's choice from how the program ended: the path it printed, or cancel (osascript's
 * error -128 "User canceled", in any language; PowerShell's empty answer; zenity's and kdialog's
 * exit code 1; a dialog closed from outside, by the timeout).
 * Anything else throws with the program's own message.
 */
export function parseSaveDialog(tool: SaveDialogTool, outcome: DialogOutcome): SaveDialogChoice {
  const chosen = outcome.stdout.replace(/\r?\n$/, '').trim()
  if (outcome.code === 0) {
    if (!chosen) return { canceled: true }
    // Windows's dialog answers a drive or a share (`C:\…`, `\\server\…`), never a rooted `\x`.
    const absolute =
      tool === 'powershell' ? /^([a-z]:\\|\\\\[^\\])/i.test(chosen) : path.posix.isAbsolute(chosen)
    if (!absolute) {
      throw new Error(`The save dialog answered "${chosen}", not a path.`)
    }
    return { path: chosen }
  }
  // Closed from outside (the timeout, a kill): nothing was chosen.
  if (outcome.code === null) return { canceled: true }
  if (tool === 'osascript' && /-128|User cancel+ed/i.test(outcome.stderr)) {
    return { canceled: true }
  }
  if ((tool === 'zenity' || tool === 'kdialog') && outcome.code === 1) return { canceled: true }
  const detail = outcome.stderr.trim().split('\n')[0]?.slice(0, 200)
  throw new Error(`The save dialog failed (exit ${outcome.code})${detail ? `: ${detail}` : ''}`)
}

/** Runs a dialog program for real: no shell, its window shown, closed after `timeout`. */
export const runDialog: DialogRunner = (command, timeout) =>
  new Promise((resolve, reject) => {
    execFile(
      command.command,
      command.args,
      {
        timeout,
        maxBuffer: 1024 * 1024,
        encoding: 'utf8',
        ...(command.env ? { env: { ...process.env, ...command.env } } : {}),
      },
      (error, stdout, stderr) => {
        const failure = error as (NodeJS.ErrnoException & { code?: unknown }) | null
        if (failure && typeof failure.code === 'string') {
          reject(failure.code === 'ENOENT' ? new Error(`No ${command.command} here.`) : failure)
          return
        }
        resolve({
          code: failure ? (typeof failure.code === 'number' ? failure.code : null) : 0,
          stdout: String(stdout),
          stderr: String(stderr),
        })
      },
    )
  })

export type ShowSaveDialogOptions = {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  /** Whether a program is on `PATH`. Default: looked up. */
  has?: (command: string) => boolean
  run?: DialogRunner
  timeout?: number
}

/**
 * Shows the system's save dialog ({@link saveDialogTool}, {@link saveDialogCommand}) and answers
 * the person's choice ({@link parseSaveDialog}), or `unavailable` (nothing shown) when this
 * machine has none. The tool used comes with a choice, as replacing needs its confirmation
 * ({@link DIALOG_CONFIRMS_OVERWRITE}).
 */
export async function showSaveDialog(
  request: SaveDialogRequest,
  options: ShowSaveDialogOptions = {},
): Promise<SaveDialogAnswer & { tool?: SaveDialogTool }> {
  const found = saveDialogTool(options.platform, options.env, options.has)
  if ('unavailable' in found) return found
  const outcome = await (options.run ?? runDialog)(
    saveDialogCommand(found.tool, request),
    options.timeout ?? SAVE_DIALOG_TIMEOUT,
  )
  return { ...parseSaveDialog(found.tool, outcome), tool: found.tool }
}

/**
 * The file to write for what the person chose: `chosen` as is when it ends in `.<extension>`,
 * else with it added (`home` → `home.png`; the format is the export's). `changed` says it was
 * added: the dialog then did not confirm replacing that name.
 */
export function withExtension(
  chosen: string,
  extension: string,
): { path: string; changed: boolean } {
  const base = chosen.slice(Math.max(chosen.lastIndexOf('/'), chosen.lastIndexOf('\\')) + 1)
  if (extensionOf(base) === extension.toLowerCase()) return { path: chosen, changed: false }
  return { path: `${chosen}.${extension}`, changed: true }
}
