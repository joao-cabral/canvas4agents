// @vitest-environment node
/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import {
  type DialogOutcome,
  type DialogRunner,
  parseSaveDialog,
  type SaveDialogCommand,
  saveDialogCommand,
  saveDialogTool,
  showSaveDialog,
  withExtension,
} from './save-dialog.js'

// The save dialog is the only way a file the person exports leaves the project: the path must be
// the one they picked in the system's own dialog, closing it must write nothing, and nothing they
// typed may run as code. These run the adapters with fake programs.

const request = { name: 'home@2x.png', folder: '/Users/ana/Downloads' }
const ok = (stdout: string): DialogOutcome => ({ code: 0, stdout, stderr: '' })

describe('saveDialogTool', () => {
  const has =
    (...found: string[]) =>
    (command: string) =>
      found.includes(command)
  it('picks the system’s dialog, or says why there is none', () => {
    expect(saveDialogTool('darwin', {}, has('osascript'))).toEqual({ tool: 'osascript' })
    expect(saveDialogTool('win32', {}, has('powershell.exe'))).toEqual({ tool: 'powershell' })
    const display = { DISPLAY: ':0' }
    expect(saveDialogTool('linux', display, has('zenity', 'kdialog'))).toEqual({ tool: 'zenity' })
    expect(saveDialogTool('linux', display, has('kdialog'))).toEqual({ tool: 'kdialog' })
    expect(saveDialogTool('linux', { WAYLAND_DISPLAY: 'wayland-0' }, has('zenity'))).toEqual({
      tool: 'zenity',
    })
    expect(saveDialogTool('linux', display, has())).toEqual({
      unavailable: 'neither zenity nor kdialog is installed',
    })
    expect(saveDialogTool('linux', {}, has('zenity'))).toEqual({ unavailable: 'no display' })
    // Over SSH the dialog would open on a screen the person does not see (or none).
    expect(saveDialogTool('darwin', { SSH_CONNECTION: '1 2 3 4' }, has('osascript'))).toEqual({
      unavailable: 'the server runs in a remote session (SSH)',
    })
  })
})

describe('saveDialogCommand', () => {
  it('macOS: choose file name, brought to the front, the request as arguments', () => {
    const { command, args } = saveDialogCommand('osascript', request)
    expect(command).toBe('osascript')
    const script = args.filter((_, index) => args[index - 1] === '-e').join('\n')
    expect(script).toContain('activate')
    expect(script).toContain(
      'choose file name with prompt (item 1 of argv) default name (item 2 of argv) default location (POSIX file (item 3 of argv) as alias)',
    )
    expect(args.slice(-3)).toEqual(['Save the export', 'home@2x.png', '/Users/ana/Downloads'])
    // A name that looks like code stays an argument.
    const tricky = saveDialogCommand('osascript', { ...request, name: '"; do shell script "x.png' })
    expect(tricky.args.at(-2)).toBe('"; do shell script "x.png')
    expect(tricky.args.filter((arg) => arg.includes('do shell script'))).toHaveLength(1)
  })

  it('Windows: SaveFileDialog with the request in variables, never in the script', () => {
    const { command, args, env } = saveDialogCommand('powershell', {
      name: "a'b.pdf",
      folder: 'C:\\Users\\Ana\\Downloads',
    })
    expect(command).toBe('powershell.exe')
    expect(args.slice(0, 4)).toEqual(['-NoProfile', '-NonInteractive', '-STA', '-Command'])
    expect(args[4]).toContain('System.Windows.Forms.SaveFileDialog')
    expect(args[4]).toContain('$dialog.OverwritePrompt = $true')
    expect(args[4]).not.toContain("a'b")
    expect(env).toMatchObject({
      C4A_SAVE_NAME: "a'b.pdf",
      C4A_SAVE_FOLDER: 'C:\\Users\\Ana\\Downloads',
      C4A_SAVE_FILTER: 'PDF file (*.pdf)|*.pdf|All files (*.*)|*.*',
    })
  })

  it('Linux: zenity confirms a replace; kdialog gets the start path', () => {
    expect(saveDialogCommand('zenity', request).args).toEqual([
      '--file-selection',
      '--save',
      '--confirm-overwrite',
      '--title=Save the export',
      '--filename=/Users/ana/Downloads/home@2x.png',
    ])
    expect(saveDialogCommand('kdialog', request).args).toEqual([
      '--title',
      'Save the export',
      '--getsavefilename',
      '/Users/ana/Downloads/home@2x.png',
    ])
  })
})

describe('parseSaveDialog', () => {
  it('reads the path each tool prints', () => {
    expect(parseSaveDialog('osascript', ok('/Users/ana/Desktop/hero.png\n'))).toEqual({
      path: '/Users/ana/Desktop/hero.png',
    })
    expect(parseSaveDialog('powershell', ok('C:\\Users\\Ana\\Desktop\\hero.png'))).toEqual({
      path: 'C:\\Users\\Ana\\Desktop\\hero.png',
    })
    expect(parseSaveDialog('zenity', ok('/home/ana/hero.png\n'))).toEqual({
      path: '/home/ana/hero.png',
    })
  })

  it('reads each tool’s cancel', () => {
    const canceled = { canceled: true }
    expect(
      parseSaveDialog('osascript', {
        code: 1,
        stdout: '',
        stderr: '0:180: execution error: User canceled. (-128)\n',
      }),
    ).toEqual(canceled)
    // macOS says it in the person's language; the code is the same.
    expect(
      parseSaveDialog('osascript', {
        code: 1,
        stdout: '',
        stderr: '0:17: execution error: Cancelado pelo usuário. (-128)\n',
      }),
    ).toEqual(canceled)
    expect(parseSaveDialog('powershell', ok(''))).toEqual(canceled)
    expect(parseSaveDialog('osascript', { code: null, stdout: '', stderr: '' })).toEqual(canceled)
    expect(parseSaveDialog('zenity', { code: 1, stdout: '', stderr: '' })).toEqual(canceled)
    expect(parseSaveDialog('kdialog', { code: 1, stdout: '', stderr: '' })).toEqual(canceled)
  })

  it('fails on anything else, never with a path it did not get', () => {
    expect(() =>
      parseSaveDialog('osascript', {
        code: 1,
        stdout: '',
        stderr: 'execution error: boom (-1700)',
      }),
    ).toThrow('The save dialog failed (exit 1): execution error: boom (-1700)')
    expect(() => parseSaveDialog('zenity', { code: 5, stdout: '', stderr: '' })).toThrow('exit 5')
    expect(() => parseSaveDialog('zenity', ok('relative/x.png'))).toThrow('not a path')
    expect(() => parseSaveDialog('powershell', ok('/not/windows.png'))).toThrow('not a path')
  })
})

describe('showSaveDialog', () => {
  it('runs the tool found and answers the choice with the tool', async () => {
    const ran: SaveDialogCommand[] = []
    const run: DialogRunner = async (command, timeout) => {
      ran.push(command)
      expect(timeout).toBeGreaterThan(60_000)
      return ok('/Users/ana/Desktop/home@2x.png\n')
    }
    const answer = await showSaveDialog(request, {
      platform: 'darwin',
      env: {},
      has: () => true,
      run,
    })
    expect(answer).toEqual({ path: '/Users/ana/Desktop/home@2x.png', tool: 'osascript' })
    expect(ran[0]?.command).toBe('osascript')
  })

  it('shows nothing where there is no dialog', async () => {
    let ran = false
    const answer = await showSaveDialog(request, {
      platform: 'linux',
      env: {},
      has: () => true,
      run: async () => {
        ran = true
        return ok('')
      },
    })
    expect(answer).toEqual({ unavailable: 'no display' })
    expect(ran).toBe(false)
  })
})

describe('withExtension', () => {
  it('adds the format’s extension when the person dropped it', () => {
    expect(withExtension('/a/hero.png', 'png')).toEqual({ path: '/a/hero.png', changed: false })
    expect(withExtension('/a/hero.PNG', 'png')).toEqual({ path: '/a/hero.PNG', changed: false })
    expect(withExtension('/a/hero', 'png')).toEqual({ path: '/a/hero.png', changed: true })
    expect(withExtension('/a.b/hero.jpg', 'png')).toEqual({
      path: '/a.b/hero.jpg.png',
      changed: true,
    })
    expect(withExtension('C:\\a\\hero', 'pdf')).toEqual({ path: 'C:\\a\\hero.pdf', changed: true })
  })
})
