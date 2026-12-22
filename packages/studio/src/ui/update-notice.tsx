import type { StudioHostAdapter, StudioUpdate } from '../api.js'
import type { Status } from './chrome.js'

/** A new version of canvas4agents: how to get it, what changed, and a way to hide it. */
export function UpdateNotice({
  update,
  host,
  onDismiss,
  onStatus,
}: {
  update: StudioUpdate
  host?: StudioHostAdapter | undefined
  onDismiss: () => void
  onStatus: (status: Status) => void
}) {
  const { latest, how, command, url } = update
  const openLink = host?.openLink
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      onStatus('Copied')
    } catch {
      onStatus('Could not copy it: select the text instead')
    }
  }
  return (
    <div className="c4a-root c4a-studio-update" role="status">
      <p className="c4a-studio-update-title">canvas4agents {latest} is available</p>
      <p className="c4a-studio-update-how">{how}</p>
      {command ? <code className="c4a-studio-update-command">{command}</code> : null}
      <div className="c4a-studio-update-actions">
        {command ? (
          <button
            className="c4a-studio-export-action"
            onClick={() => void copy(command)}
            type="button"
          >
            Copy
          </button>
        ) : null}
        <a
          className="c4a-studio-export-action"
          href={url}
          onClick={(event) => {
            if (!openLink) return
            event.preventDefault()
            void Promise.resolve(openLink.call(host, url))
              .catch(() => false)
              .then((opened) => {
                if (!opened) onStatus(`Could not open ${url}`)
              })
          }}
          rel="noreferrer"
          target="_blank"
        >
          What's new
        </a>
        <button className="c4a-studio-export-action" onClick={onDismiss} type="button">
          Dismiss
        </button>
      </div>
    </div>
  )
}
