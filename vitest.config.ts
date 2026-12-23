import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const core = (file: string) =>
  fileURLToPath(new URL(`./packages/canvas4agents/src/${file}`, import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: 'canvas4agents/react/library', replacement: core('react/library/index.ts') },
      { find: 'canvas4agents/react', replacement: core('react/index.ts') },
      { find: 'canvas4agents/agent/findings', replacement: core('agent/findings.ts') },
      { find: 'canvas4agents/export', replacement: core('export/index.ts') },
      { find: 'canvas4agents/agent', replacement: core('agent/index.ts') },
      { find: /^canvas4agents$/, replacement: core('index.ts') },
      {
        find: '@canvas4agents/studio/server',
        replacement: fileURLToPath(
          new URL('./packages/studio/src/server/index.ts', import.meta.url),
        ),
      },
      {
        find: /^@canvas4agents\/studio$/,
        replacement: fileURLToPath(new URL('./packages/studio/src/index.ts', import.meta.url)),
      },
      {
        find: '@canvas4agents/workspace',
        replacement: fileURLToPath(new URL('./packages/workspace/src/index.ts', import.meta.url)),
      },
    ],
  },
  test: {
    environment: 'jsdom',
    // Never this person's own folder.
    env: { CANVAS4AGENTS_HOME: mkdtempSync(path.join(tmpdir(), 'c4a-home-')) },
    include: ['packages/*/src/**/*.test.ts', 'packages/*/src/**/*.test.tsx'],
  },
})
