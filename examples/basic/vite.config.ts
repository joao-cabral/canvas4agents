import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve: {
    alias: {
      canvas4agents: fileURLToPath(
        new URL('../../packages/canvas4agents/src/index.ts', import.meta.url),
      ),
    },
  },
})
