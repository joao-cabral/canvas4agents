import { useEffect, useRef, useState } from 'react'
import { AGENT_CLIENTS, type AgentClientStep, agentPrompt, serverArgs } from './agent-clients.js'

const STORAGE_KEY = 'c4a-demo-agent-client'
const MODE_KEY = 'c4a-demo-connect-mode'

export type AgentStatus = 'off' | 'connecting' | 'connected' | 'closed'

/** Who does the setup: the person, following the steps, or their agent, from a prompt. */
type Mode = 'human' | 'agent'

const MODES: readonly { id: Mode; name: string }[] = [
  { id: 'human', name: 'For humans' },
  { id: 'agent', name: 'For agents' },
]

type ConnectDialogProps = {
  open: boolean
  onClose: () => void
  status: AgentStatus
  /** The page's origin; localhost pages need no --allow-origin. */
  origin: string
  local: boolean
}

function stored(key: string) {
  try {
    return localStorage.getItem(key) ?? undefined
  } catch {
    return undefined
  }
}

function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {}
}

/** Puts the text of a code block in the selection, so it can be copied by hand. */
function selectContents(element: Element | null) {
  const selection = window.getSelection()
  if (!element || !selection) return
  const range = document.createRange()
  range.selectNodeContents(element)
  selection.removeAllRanges()
  selection.addRange(range)
}

const STATUS_TEXT: Record<AgentStatus, string> = {
  off: 'Not connected',
  connecting: 'Waiting for your agent on ws://localhost:4747…',
  connected: 'Connected. Ask your agent to edit an artboard.',
  closed: 'Disconnected. Start your agent again.',
}

const COPY_KEYS =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘C' : 'Ctrl+C'

type CopyState = { index: number; result: 'copied' | 'failed' }

/** Pick your agent client and get the exact setup for it, to do yourself or to hand to an agent. */
export function ConnectDialog({ open, onClose, status, origin, local }: ConnectDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [clientId, setClientId] = useState(() => stored(STORAGE_KEY) ?? AGENT_CLIENTS[0]?.id)
  const [mode, setMode] = useState<Mode>(() => (stored(MODE_KEY) === 'agent' ? 'agent' : 'human'))
  const [copy, setCopy] = useState<CopyState>()

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const client = AGENT_CLIENTS.find((entry) => entry.id === clientId) ?? AGENT_CLIENTS[0]
  const args = serverArgs(origin, local)
  let steps: AgentClientStep[] = []
  if (client && mode === 'human') steps = client.steps(args)
  if (client && mode === 'agent') {
    const prompt = agentPrompt(client, args)
    steps = prompt
      ? [
          {
            text: 'Paste this into an agent that can run commands and edit files on this machine:',
            code: prompt,
          },
          { text: 'Restart what it tells you to, then ask your agent to edit an artboard here.' },
        ]
      : [
          {
            text: `${client.name} is set up outside your machine, so an agent cannot do it for you. Follow the steps in For humans.`,
          },
        ]
  }

  const chooseClient = (id: string) => {
    setClientId(id)
    setCopy(undefined)
    store(STORAGE_KEY, id)
  }

  const chooseMode = (next: Mode) => {
    setMode(next)
    setCopy(undefined)
    store(MODE_KEY, next)
  }

  const copyCode = async (index: number, code: string, block: Element | null) => {
    let result: CopyState['result'] = 'copied'
    try {
      await navigator.clipboard.writeText(code)
    } catch {
      result = 'failed'
      selectContents(block)
    }
    setCopy({ index, result })
    setTimeout(
      () => setCopy((current) => (current?.index === index ? undefined : current)),
      result === 'copied' ? 1500 : 4000,
    )
  }

  return (
    <dialog className="demo-dialog demo-connect" onClose={onClose} ref={dialog}>
      <h2>Connect your agent</h2>
      <p>
        The canvas4agents MCP server runs on your machine and talks to this page. Your HTML never
        leaves your browser and your agent.
      </p>
      <div aria-label="Who sets it up" className="demo-mode" role="radiogroup">
        {MODES.map((entry) => (
          // biome-ignore lint/a11y/useSemanticElements: a segmented control reads better than radio inputs.
          <button
            aria-checked={entry.id === mode}
            key={entry.id}
            onClick={() => chooseMode(entry.id)}
            role="radio"
            type="button"
          >
            {entry.name}
          </button>
        ))}
      </div>
      <div aria-label="Agent client" className="demo-clients" role="radiogroup">
        {AGENT_CLIENTS.map((entry) => (
          // biome-ignore lint/a11y/useSemanticElements: a row of pill buttons reads better than radio inputs.
          <button
            aria-checked={entry.id === client?.id}
            key={entry.id}
            onClick={() => chooseClient(entry.id)}
            role="radio"
            type="button"
          >
            {entry.name}
          </button>
        ))}
      </div>
      <ol className="demo-steps">
        {steps.map((step, index) => {
          const result = copy?.index === index ? copy.result : undefined
          return (
            <li key={step.text}>
              <span>{step.text}</span>
              {step.code ? (
                <div className="demo-code" data-copy={result}>
                  <pre>
                    <code>{step.code}</code>
                  </pre>
                  <button
                    aria-live="polite"
                    onClick={(event) =>
                      void copyCode(
                        index,
                        step.code ?? '',
                        event.currentTarget.parentElement?.querySelector('code') ?? null,
                      )
                    }
                    type="button"
                  >
                    {result === 'copied' ? (
                      <>
                        <svg aria-hidden="true" height="12" viewBox="0 0 16 16" width="12">
                          <path
                            d="M3 8.5 6.5 12 13 4.5"
                            fill="none"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                          />
                        </svg>
                        Copied
                      </>
                    ) : result === 'failed' ? (
                      `Press ${COPY_KEYS}`
                    ) : (
                      'Copy'
                    )}
                  </button>
                </div>
              ) : null}
            </li>
          )
        })}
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
