// Where the canvas is saved: said in the files' menu, which opens this panel to move it between
// the project's folder and this computer's.
import { useState } from 'react'
import type { StudioApi, StudioPlace } from '../api.js'
import type { Status } from './chrome.js'

export type PlaceProps = {
  api: StudioApi
  /** The project's key. */
  project: string
  place: StudioPlace
  /** Waits for the edits still being saved, so the canvas moves with them. */
  settle: () => Promise<void>
  /** Reads the state now. */
  refresh: () => void
  onStatus: (status: Status) => void
}

const WORDS = {
  computer: {
    item: 'Saved on this computer…',
    title: 'This canvas is saved on this computer',
    text: 'It is not one of the project’s files, so it does not go to Git. Every session and copy of this project on this computer shows it.',
    move: 'Keep on this computer',
    ask: 'Keep on this computer?',
    does: 'The canvas moves out of the project, with its comments, to the folder below. If it is in Git already, your next commit removes it from there.',
    done: 'The canvas is now kept on this computer',
  },
  project: {
    item: 'Saved in the project…',
    title: 'This canvas is saved in the project',
    text: 'It is one of the project’s files: it goes to Git when you commit it, and your team gets it.',
    move: 'Save in the project',
    ask: 'Save in the project?',
    does: 'The canvas moves to the folder below, with its comments. It goes to Git when you commit it, and your team gets it.',
    done: 'The canvas is now saved in the project',
  },
} as const

const WORKTREES = {
  all: 'That is the project’s main folder, so every copy of the project on this computer still shows it.',
  this: 'The other copies of the project on this computer show it only once they get it from Git.',
} as const

/** The files' menu row that says where the canvas is. */
export const placeLabel = (place: StudioPlace) => WORDS[place.kind].item

export function PlacePanel({
  api,
  project,
  place,
  settle,
  refresh,
  onStatus,
  onClose,
}: PlaceProps & { onClose: () => void }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string>()
  const to = place.kind === 'project' ? 'computer' : 'project'
  const words = WORDS[place.kind]
  const next = WORDS[to]

  const move = async () => {
    setBusy(true)
    setFailed(undefined)
    try {
      await settle()
      await api.moveCanvas?.(project, to)
      refresh()
      onStatus(next.done)
      onClose()
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : String(cause))
      setBusy(false)
    }
  }

  if (!asking) {
    return (
      <div className="c4a-studio-share">
        <h2>{words.title}</h2>
        <p>{words.text}</p>
        <code className="c4a-studio-place-folder">{place.folder}</code>
        <div className="c4a-studio-dialog-buttons">
          <button className="c4a-button" onClick={onClose} type="button">
            Close
          </button>
          {place.other && api.moveCanvas ? (
            <button
              className="c4a-button c4a-studio-share-outline"
              onClick={() => setAsking(true)}
              type="button"
            >
              {next.move}…
            </button>
          ) : null}
        </div>
      </div>
    )
  }
  return (
    <div aria-busy={busy} className="c4a-studio-share">
      <h2>{next.ask}</h2>
      <p>{next.does}</p>
      {to === 'project' && place.worktrees ? <p>{WORKTREES[place.worktrees]}</p> : null}
      <code className="c4a-studio-place-folder">{place.other}</code>
      {failed ? (
        <p className="c4a-studio-share-error" role="alert">
          {failed}
        </p>
      ) : null}
      <div className="c4a-studio-dialog-buttons">
        <button className="c4a-button" disabled={busy} onClick={onClose} type="button">
          Cancel
        </button>
        <button
          className="c4a-button c4a-button-primary"
          disabled={busy}
          onClick={() => void move()}
          type="button"
        >
          {busy ? 'Moving…' : next.move}
        </button>
      </div>
    </div>
  )
}
