// The Studio as an MCP App View: for now a preview that reads the project through the app-only
// tool `canvas_studio` (op `state`). The next phase mounts the Studio here; the build
// (vite.config.ts) inlines whatever this entry imports into one HTML file.
import { App } from '@modelcontextprotocol/ext-apps/app-with-deps'
import type { StudioProject, StudioState } from '../src/api.js'

declare const __STUDIO_VERSION__: string

const TOOL = 'canvas_studio'

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const status = element('status')
const section = element('project')
const refresh = element<HTMLButtonElement>('refresh')
const modeButton = element<HTMLButtonElement>('mode')
const footer = element('host')

/** The project and file the tool that opened the View named (`canvas_open`'s result). */
let shown: { project?: string; file?: string } = {}

const app = new App({ name: 'canvas4agents Studio', version: __STUDIO_VERSION__ })

function say(text: string, error = false) {
  status.textContent = text
  status.classList.toggle('error', error)
}

function node(tag: string, text?: string, className?: string): HTMLElement {
  const created = document.createElement(tag)
  if (text !== undefined) created.textContent = text
  if (className) created.className = className
  return created
}

/** Calls an op of the Studio's backend; rejects with the server's message. */
async function call<T>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const answer = await app.callServerTool({ name: TOOL, arguments: { op, ...args } })
  const content = answer.structuredContent as Record<string, unknown> | undefined
  if (answer.isError) {
    const error = content?.error as { message?: string } | undefined
    const text = answer.content?.find((item) => item.type === 'text')
    throw new Error(error?.message ?? (text && 'text' in text ? text.text : 'The tool failed.'))
  }
  return content as T
}

function render(project: StudioProject | undefined) {
  section.replaceChildren()
  section.hidden = false
  if (!project) {
    section.append(node('p', 'No project with artboards yet. Ask the agent for a page.'))
    return
  }
  section.append(
    node('h2', `${project.name} · ${project.file.name}`),
    node(
      'p',
      `${project.files.length} file${project.files.length === 1 ? '' : 's'}: ${project.files
        .map((file) => `${file.name} (${file.count})`)
        .join(', ')}`,
      'meta',
    ),
  )
  const list = node('ul')
  for (const artboard of project.artboards) {
    const item = node('li')
    item.append(
      node('span', artboard.name),
      node('span', `${artboard.id}${artboard.group ? ` · ${artboard.group}` : ''}`, 'meta'),
    )
    list.append(item)
  }
  if (!project.artboards.length) list.append(node('li', 'No artboards in this file.', 'meta'))
  section.append(list)
}

async function load() {
  refresh.disabled = true
  try {
    const state = await call<StudioState>('state', {
      ...(shown.project ? { project: shown.project } : {}),
      ...(shown.file ? { slug: shown.file } : {}),
    })
    render(state.projects.find((project) => project.key === shown.project) ?? state.projects[0])
    say(`Read ${new Date().toLocaleTimeString()}`)
  } catch (error) {
    say(error instanceof Error ? error.message : String(error), true)
  } finally {
    refresh.disabled = false
  }
}

/** The host's name, mode and what it offers, for whoever tries the preview in a new host. */
function describeHost() {
  const context = app.getHostContext()
  document.documentElement.classList.toggle('c4a-dark', context?.theme === 'dark')
  const capabilities = app.getHostCapabilities() ?? {}
  const offers = (['message', 'updateModelContext', 'downloadFile', 'openLinks'] as const).filter(
    (name) => capabilities[name],
  )
  const host = app.getHostVersion()
  footer.textContent = [
    host ? `${host.name} ${host.version}` : 'Unknown host',
    `mode: ${context?.displayMode ?? 'inline'}`,
    `offers: ${offers.join(', ') || 'none of message, updateModelContext, downloadFile, openLinks'}`,
  ].join(' · ')
  const modes = context?.availableDisplayModes ?? []
  const next = context?.displayMode === 'fullscreen' ? 'inline' : 'fullscreen'
  modeButton.hidden = !modes.includes(next)
  modeButton.textContent = next === 'fullscreen' ? 'Full screen' : 'Back to the chat'
  modeButton.dataset.mode = next
}

app.ontoolresult = (result) => {
  const content = result.structuredContent as
    | { project?: unknown; file?: { slug?: unknown } }
    | undefined
  shown = {
    ...(typeof content?.project === 'string' ? { project: content.project } : {}),
    ...(typeof content?.file?.slug === 'string' ? { file: content.file.slug } : {}),
  }
  void load()
}
app.onhostcontextchanged = () => describeHost()

refresh.addEventListener('click', () => void load())
// Hosts grant a display mode only right after a click.
modeButton.addEventListener('click', () => {
  const mode = modeButton.dataset.mode === 'inline' ? 'inline' : 'fullscreen'
  app
    .requestDisplayMode({ mode })
    .then(() => describeHost())
    .catch((error: unknown) => say(`No ${mode}: ${String(error)}`, true))
})

app
  .connect()
  .then(() => {
    describeHost()
    return load()
  })
  .catch((error: unknown) => say(`Not connected to a chat: ${String(error)}`, true))
