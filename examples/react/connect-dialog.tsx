import { useEffect, useRef, useState } from 'react'
import { AGENT_CLIENTS, serverArgs } from './agent-clients.js'

const STORAGE_KEY = 'c4a-demo-agent-client'

export type AgentStatus = 'off' | 'connecting' | 'connected' | 'closed'

type ConnectDialogProps = {
  open: boolean
  onClose: () => void
  status: AgentStatus
  /** The page's origin; localhost pages need no --allow-origin. */
  origin: string
  local: boolean
}

function storedClient() {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? AGENT_CLIENTS[0]?.id
  } catch {
    return AGENT_CLIENTS[0]?.id
  }
}

const STATUS_TEXT: Record<AgentStatus, string> = {
  off: 'Not connected',
  connecting: 'Waiting for your agent on ws://localhost:4747…',
  connected: 'Connected. Ask your agent to edit an artboard.',
  closed: 'Disconnected. Start your agent again.',
}

/** Pick your agent client and get the exact setup for it. */
export function ConnectDialog({ open, onClose, status, origin, local }: ConnectDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [clientId, setClientId] = useState(storedClient)
  const [copied, setCopied] = useState<number>()

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const client = AGENT_CLIENTS.find((entry) => entry.id === clientId) ?? AGENT_CLIENTS[0]
  const steps = client ? client.steps(serverArgs(origin, local)) : []

  const choose = (id: string) => {
    setClientId(id)
    setCopied(undefined)
    try {
      localStorage.setItem(STORAGE_KEY, id)
    } catch {}
  }

  const copy = async (index: number, code: string) => {
    await navigator.clipboard.writeText(code)
    setCopied(index)
    setTimeout(() => setCopied((current) => (current === index ? undefined : current)), 1500)
  }

  return (
    <dialog className="demo-dialog demo-connect" onClose={onClose} ref={dialog}>
      <h2>Connect your agent</h2>
      <p>
        The canvas4agents MCP server runs on your machine and talks to this page. Your HTML never
        leaves your browser and your agent.
      </p>
      <div aria-label="Agent client" className="demo-clients" role="radiogroup">
        {AGENT_CLIENTS.map((entry) => (
          // biome-ignore lint/a11y/useSemanticElements: a row of pill buttons reads better than radio inputs.
          <button
            aria-checked={entry.id === client?.id}
            key={entry.id}
            onClick={() => choose(entry.id)}
            role="radio"
            type="button"
          >
            {entry.name}
          </button>
        ))}
      </div>
      <ol className="demo-steps">
        {steps.map((step, index) => (
          <li key={step.text}>
            <span>{step.text}</span>
            {step.code ? (
              <div className="demo-code">
                <pre>
                  <code>{step.code}</code>
                </pre>
                <button onClick={() => void copy(index, step.code ?? '')} type="button">
                  {copied === index ? 'Copied' : 'Copy'}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      <div className="demo-dialog-actions">
        <span className="demo-connect-status" data-status={status}>
          {STATUS_TEXT[status]}
        </span>
        <span className="demo-spacer" />
        <button className="demo-primary" onClick={onClose} type="button">
          {status === 'connected' ? 'Done' : 'Close'}
        </button>
      </div>
    </dialog>
  )
}
