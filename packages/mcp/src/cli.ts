#!/usr/bin/env node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { DEFAULT_LIVE_PORT, type DocumentStore } from 'canvas4agents/agent'
import { createDirectoryStore } from './directory-store.js'
import { type LiveHub, startLiveHub } from './live-hub.js'
import { createCanvasMcpServer } from './server.js'

const HELP = `canvas4agents-mcp: MCP server for editing HTML documents with version checks.

Usage:
  canvas4agents-mcp --dir <folder>        documents = the .html files in the folder
  canvas4agents-mcp --live [--port 4747]  documents = artboards open in the browser editor

Options:
  --dir <folder>          Serve the HTML files under this folder.
  --live                  Open a WebSocket for the browser editor (canvas4agents/react).
  --port <n>              WebSocket port in live mode. Default ${DEFAULT_LIVE_PORT}.
  --allow-origin <url>    Page origin allowed to connect in live mode (repeatable).
                          Default: any localhost origin.
  --http <port>           Serve MCP over streamable HTTP at http://127.0.0.1:<port>/mcp
                          instead of stdio.
  --allow-host <host>     With --http: another Host header to accept (repeatable), such as a
                          tunnel's host for clients that only reach servers on the internet.
                          Anyone who reaches that host can use the server.
  -h, --help              Show this help.
`

const log = (message: string) => process.stderr.write(`[canvas4agents] ${message}\n`)

function packageVersion(): string {
  try {
    const url = new URL('../package.json', import.meta.url)
    return (JSON.parse(readFileSync(url, 'utf8')) as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      live: { type: 'boolean' },
      port: { type: 'string' },
      'allow-origin': { type: 'string', multiple: true },
      http: { type: 'string' },
      'allow-host': { type: 'string', multiple: true },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help || (!values.dir && !values.live) || (values.dir && values.live)) {
    process.stderr.write(HELP)
    process.exit(values.help ? 0 : 1)
  }

  let store: DocumentStore
  let live: LiveHub | undefined
  if (values.live) {
    const port = values.port ? Number(values.port) : DEFAULT_LIVE_PORT
    live = await startLiveHub({
      port,
      ...(values['allow-origin'] ? { allowedOrigins: values['allow-origin'] } : {}),
      log,
    })
    store = live
    log(`Live: waiting for the editor on ws://localhost:${live.port}`)
  } else {
    const directory = resolve(values.dir as string)
    store = createDirectoryStore(directory)
    log(`Serving the HTML files in ${directory}`)
  }

  const version = packageVersion()
  const create = () => createCanvasMcpServer({ store, ...(live ? { live } : {}), version })

  if (values.http) {
    const port = Number(values.http)
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`, ...(values['allow-host'] ?? [])]
    const http = createServer(async (request, response) => {
      if (!request.url?.startsWith('/mcp')) {
        response.writeHead(404).end()
        return
      }
      // Stateless: one server and transport per request.
      const server = create()
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableDnsRebindingProtection: true,
        allowedHosts: hosts,
      })
      response.on('close', () => {
        void transport.close()
        void server.close()
      })
      try {
        await server.connect(transport)
        await transport.handleRequest(request, response)
      } catch (error) {
        log(`HTTP request failed: ${error instanceof Error ? error.message : String(error)}`)
        if (!response.headersSent) response.writeHead(500).end()
      }
    })
    http.listen(port, '127.0.0.1', () => {
      log(`MCP over HTTP at http://127.0.0.1:${port}/mcp`)
      for (const host of values['allow-host'] ?? []) log(`Also answering requests for ${host}`)
    })
  } else {
    await create().connect(new StdioServerTransport())
  }

  const stop = async () => {
    await live?.close()
    process.exit(0)
  }
  process.on('SIGINT', () => void stop())
  process.on('SIGTERM', () => void stop())
  if (!values.http) process.stdin.on('close', () => void stop())
}

main().catch((error: unknown) => {
  log(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
