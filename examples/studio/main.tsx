// The online demo: the Studio on a project kept in the page (no server), with paste and an agent
// connected over MCP (`canvas4agents-mcp --live`).
import 'canvas4agents/react/styles.css'
import '../../packages/studio/src/styles.css'
import '../react/style.css'
import './style.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app.js'

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
