import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const core = (path: string) =>
  fileURLToPath(new URL(`./packages/canvas4agents/src/${path}`, import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: 'canvas4agents/react', replacement: core('react/index.ts') },
      { find: 'canvas4agents/agent', replacement: core('agent/index.ts') },
      { find: /^canvas4agents$/, replacement: core('index.ts') },
      {
        find: '@canvas4agents/workspace',
        replacement: fileURLToPath(new URL('./packages/workspace/src/index.ts', import.meta.url)),
      },
    ],
  },
  test: {
    environment: 'jsdom',
    include: ['packages/*/src/**/*.test.ts', 'packages/*/src/**/*.test.tsx'],
  },
})
