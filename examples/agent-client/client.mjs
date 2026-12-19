#!/usr/bin/env node
// A test MCP client: starts `canvas4agents-mcp` over stdio and walks through what an agent does.
//
//   npm run build
//   node examples/agent-client/client.mjs edit --live        # needs the demo (or examples/react) with ?live=1
//   node examples/agent-client/client.mjs conflict --live
//   node examples/agent-client/client.mjs edit --dir ./pages
//   node examples/agent-client/client.mjs edit --project ./my-app   # canvas files in .canvas4agents
//   node examples/agent-client/client.mjs edit --studio ./my-app    # the same, shown in the Studio
//
// `edit`: list → describe → apply (changes the first <h1>) → capture (live).
// `conflict`: reads a document, waits for a hand edit in the editor, applies with the old
// version (conflict), reads again and applies on the new version.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    live: { type: 'boolean' },
    dir: { type: 'string' },
    project: { type: 'string' },
    studio: { type: 'string' },
    wait: { type: 'string', default: '0' },
    port: { type: 'string' },
    document: { type: 'string' },
    title: { type: 'string', default: 'Edited by an agent, live' },
    out: { type: 'string', default: '.' },
  },
})
const scenario = positionals[0] ?? 'edit'
if (values.studio) values.project = values.studio
const serverArgs = values.studio
  ? ['--studio', values.studio, '--studio-port', '4800']
  : [
      ...(values.project ? ['--project', values.project] : []),
      ...(values.live ? ['--live', ...(values.port ? ['--port', values.port] : [])] : []),
      ...(!values.project && !values.live ? ['--dir', values.dir ?? '.'] : []),
    ]

const cli = new URL('../../packages/mcp/dist/cli.js', import.meta.url).pathname
const client = new Client({ name: 'canvas4agents-test-client', version: '0.0.0' })
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [cli, ...serverArgs],
    stderr: 'inherit',
  }),
)

const step = (title) => console.log(`\n── ${title}`)
const text = (result) => result.content.find((part) => part.type === 'text')?.text ?? ''
const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args })
  return { result, text: text(result), json: () => JSON.parse(text(result)) }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function documents() {
  for (let attempt = 0; attempt < 60; attempt++) {
    const { result, json } = await call('canvas_list')
    const artboards = result.isError ? [] : json().files.flatMap((file) => file.artboards)
    if (artboards.length) return artboards
    if (values.project && attempt === 0) {
      step('canvas_create (the project has no artboard yet)')
      const created = await call('canvas_create', {
        artboards: [
          {
            name: 'Home',
            html: '<!doctype html><html><body><h1>Small batch coffee</h1></body></html>',
          },
        ],
      })
      console.log(created.text)
      continue
    }
    if (attempt === 0) console.log('Waiting for the editor to connect…')
    await sleep(1000)
  }
  throw new Error('No documents: is the editor open with ?live=1?')
}

step('canvas_list')
// --wait <ms>: time to open the editor (the Studio prints its address above) before the agent starts.
await sleep(Number(values.wait))
const list = await documents()
for (const document of list) {
  console.log(
    `${document.id}  ${document.name ?? ''}  version ${document.version}  edited by ${document.editedBy}`,
  )
}
const target = list.find((document) => document.id === values.document) ?? list[0]

if (scenario === 'edit') {
  step(`canvas_describe ${target.id}`)
  const described = await call('canvas_describe', { id: target.id, maxNodes: 40 })
  console.log(described.text)
  const version = /version: (\S+)/.exec(described.text)?.[1]
  const h1 = /\[([\d.]+)\] h1/.exec(described.text)?.[1]
  if (!h1) throw new Error('No <h1> in the outline')

  step(`canvas_apply: setText on nodeId ${h1}`)
  const applied = await call('canvas_apply', {
    id: target.id,
    baseVersion: version,
    operations: [{ op: 'setText', nodeId: h1, content: values.title }],
  })
  console.log(applied.text)

  if (values.live || values.studio) {
    step('canvas_capture')
    await sleep(800)
    const captured = await call('canvas_capture', {
      id: target.id,
      rect: { x: 0, y: 0, width: 1280, height: 720 },
    })
    const image = captured.result.content.find((part) => part.type === 'image')
    if (image) {
      const file = join(values.out, `capture-${target.id.replace(/[:/]/g, '-')}.png`)
      await writeFile(file, Buffer.from(image.data, 'base64'))
      console.log(`${text(captured.result)} → ${file}`)
    } else {
      console.log(captured.text)
    }
  }
} else if (scenario === 'conflict') {
  step(`canvas_read ${target.id}`)
  const first = (await call('canvas_read', { id: target.id })).json()
  console.log(`version ${first.version}, edited by ${first.editedBy}`)
  console.log('Now edit this document by hand in the editor (waiting up to 3 minutes)…')
  let current = first
  for (let attempt = 0; attempt < 180 && current.version === first.version; attempt++) {
    await sleep(1000)
    current = (await call('canvas_read', { id: target.id })).json()
  }
  if (current.version === first.version) throw new Error('No hand edit arrived')
  console.log(`The document changed: version ${current.version}, edited by ${current.editedBy}`)

  step('canvas_apply with the OLD baseVersion')
  const stale = await call('canvas_apply', {
    id: target.id,
    baseVersion: first.version,
    operations: [{ op: 'setText', selector: 'h1', content: 'Written from a stale read' }],
  })
  console.log(stale.text)

  step('canvas_read again, then apply on the new version')
  const fresh = (await call('canvas_read', { id: target.id })).json()
  const retried = await call('canvas_apply', {
    id: target.id,
    baseVersion: fresh.version,
    operations: [{ op: 'setText', selector: 'h1', content: values.title }],
  })
  console.log(retried.text)
} else {
  throw new Error(`Unknown scenario "${scenario}" (edit, conflict)`)
}

await client.close()
