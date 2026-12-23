import { CheckIcon, LinkIcon, Popover, type usePopover } from 'canvas4agents/react'
import { type RefObject, useEffect, useState } from 'react'
import type { StudioApi, StudioHostAdapter, StudioShare } from '../api.js'
import type { Status } from './chrome.js'

export type ShareProps = {
  api: StudioApi
  host?: StudioHostAdapter | undefined
  /** The file's key and what is known of its link. */
  file: string
  share: StudioShare
  artboards: readonly { id: string; name: string; group?: string }[]
  /** The artboard in use: its proposals are the ones chosen first. */
  active?: string | undefined
  /** Waits for the edits still being saved, so the link never gets an older design. */
  settle: () => Promise<void>
  /** Reads the state now. */
  refresh: () => void
  onStatus: (status: Status) => void
}

const COPIED_MS = 2000

const time = (at: number) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(at)

/** The artboards chosen first: the proposals of the one in use, else every one. */
export function firstChoice(artboards: ShareProps['artboards'], active?: string): string[] {
  const group = artboards.find((artboard) => artboard.id === active)?.group
  return artboards.filter((artboard) => !group || artboard.group === group).map(({ id }) => id)
}

/** What the Share menu shows: sign in, choose the artboards, or the link and what to do with it. */
export function SharePanel({
  api,
  host,
  file,
  share,
  artboards,
  active,
  settle,
  refresh,
  onStatus,
}: ShareProps) {
  const [busy, setBusy] = useState<string>()
  const [failed, setFailed] = useState<string>()
  const [step, setStep] = useState<'choose' | 'stop'>()
  const [chosen, setChosen] = useState<readonly string[]>(
    () => share.link?.artboards ?? firstChoice(artboards, active),
  )
  const { link } = share
  const listed = artboards.filter((artboard) => chosen.includes(artboard.id))

  const run = async (label: string, action: () => Promise<unknown>) => {
    setBusy(label)
    setFailed(undefined)
    try {
      await action()
      setStep(undefined)
      refresh()
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(undefined)
    }
  }
  const open = async (url: string) => {
    if (!host?.openLink) return void window.open(url, '_blank', 'noopener')
    const opened = await Promise.resolve(host.openLink(url)).catch(() => false)
    if (!opened) onStatus(`Could not open ${url}`)
  }
  const signIn = () =>
    run('Opening the browser', async () => {
      const started = await api.signInToShare?.()
      if (started) await open(started.url)
    })
  const send = (ids: readonly string[]) =>
    run(link ? 'Updating the link' : 'Creating the link', async () => {
      await settle()
      await api.share?.(file, ids)
      onStatus(link ? 'Updated the link' : 'Created the link')
    })
  // Said on the button itself, where the person is looking.
  const [copied, setCopied] = useState(0)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(0), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async (url: string) => {
    setFailed(undefined)
    try {
      await navigator.clipboard.writeText(url)
      setCopied((count) => count + 1)
    } catch {
      setCopied(0)
      setFailed('Could not copy the link. Select the address and copy it.')
    }
  }
  const problem = failed ?? share.error
  const error = problem ? (
    <p className="c4a-studio-share-error" role="alert">
      {problem}
    </p>
  ) : null

  const account = (
    <p className="c4a-studio-share-account">
      Signed in as {share.account}
      <button
        className="c4a-studio-status-action"
        onClick={() => void run('Signing out', async () => api.signOutOfShare?.())}
        type="button"
      >
        Sign out
      </button>
    </p>
  )

  if (busy) {
    return (
      <div aria-busy="true" className="c4a-studio-share">
        <h2>{busy}…</h2>
        <p>One moment.</p>
      </div>
    )
  }
  if (!share.account) {
    return share.signIn ? (
      <div className="c4a-studio-share">
        <h2>Approve in your browser</h2>
        <p>Check that the page shows this same code, then choose Connect.</p>
        <p className="c4a-studio-share-code">{share.signIn.code}</p>
        {failed ? error : null}
        <div className="c4a-studio-dialog-buttons">
          <button className="c4a-button" onClick={() => void signIn()} type="button">
            Start again
          </button>
          <button
            className="c4a-button c4a-studio-share-outline"
            onClick={() => void open(share.signIn?.url ?? '')}
            type="button"
          >
            Open the page again
          </button>
        </div>
      </div>
    ) : (
      <div className="c4a-studio-share">
        <h2>{link ? 'Sign in again' : 'Sign in to share'}</h2>
        <p>The link belongs to your account, so only you can update it or stop sharing.</p>
        {failed || (share.error && !link) ? error : null}
        <button
          className="c4a-button c4a-button-primary"
          onClick={() => void signIn()}
          type="button"
        >
          Sign in with the browser
        </button>
      </div>
    )
  }
  if (!artboards.length && !link) {
    return (
      <div className="c4a-studio-share">
        <h2>Nothing to share yet</h2>
        <p>Add an artboard to this canvas, then create the link.</p>
      </div>
    )
  }
  if (link && step === 'stop') {
    return (
      <div className="c4a-studio-share">
        <h2>Stop sharing this link?</h2>
        <p>The link stops working for everyone. Its comments stay in your canvas.</p>
        {failed ? error : null}
        <div className="c4a-studio-dialog-buttons">
          <button className="c4a-button" onClick={() => setStep(undefined)} type="button">
            Cancel
          </button>
          <button
            className="c4a-button c4a-studio-button-danger"
            onClick={() =>
              void run('Stopping', async () => {
                await api.stopSharing?.(file)
                onStatus('Stopped sharing')
              })
            }
            type="button"
          >
            Stop sharing
          </button>
        </div>
      </div>
    )
  }
  if (!link || step === 'choose') {
    const all = listed.length === artboards.length
    return (
      <div className="c4a-studio-share">
        <h2>Share for review</h2>
        <p>Anyone with the link can view. People sign in to comment.</p>
        {error}
        <div className="c4a-studio-share-list">
          <label>
            <input
              checked={all}
              onChange={() => setChosen(all ? [] : artboards.map(({ id }) => id))}
              type="checkbox"
            />
            <span>All artboards ({artboards.length})</span>
          </label>
          {artboards.map(({ id, name }) => (
            <label key={id} title={name}>
              <input
                checked={chosen.includes(id)}
                onChange={(event) =>
                  setChosen((current) =>
                    event.target.checked ? [...current, id] : current.filter((item) => item !== id),
                  )
                }
                type="checkbox"
              />
              <span>{name}</span>
            </label>
          ))}
        </div>
        <div className="c4a-studio-dialog-buttons">
          {link ? (
            <button className="c4a-button" onClick={() => setStep(undefined)} type="button">
              Cancel
            </button>
          ) : null}
          <button
            className="c4a-button c4a-button-primary"
            disabled={!listed.length}
            onClick={() => void send(listed.map(({ id }) => id))}
            type="button"
          >
            {link ? 'Update link' : 'Create link'}
            {` to ${listed.length} artboard${listed.length === 1 ? '' : 's'}`}
          </button>
        </div>
        {link ? null : account}
      </div>
    )
  }
  const nameOf = (id: string) => artboards.find((artboard) => artboard.id === id)?.name
  const left = link.artboards.filter((id) => nameOf(id))
  const changed = link.changed.length
  return (
    <div className="c4a-studio-share">
      <h2>Share for review</h2>
      <p>Anyone with the link can view. People sign in to comment.</p>
      {error}
      <div className="c4a-studio-share-link">
        <input
          aria-label="Review link"
          onFocus={(event) => event.target.select()}
          readOnly
          value={link.url}
        />
        <button
          className={`c4a-button c4a-studio-share-copy ${changed ? 'c4a-studio-share-outline' : 'c4a-button-primary'}`}
          data-copied={copied ? '' : undefined}
          onClick={() => void copy(link.url)}
          type="button"
        >
          {copied ? (
            <>
              <CheckIcon size={13} />
              Copied
            </>
          ) : (
            'Copy link'
          )}
        </button>
        <span aria-live="polite" className="c4a-studio-share-said">
          {copied ? 'Link copied' : ''}
        </span>
      </div>
      {changed ? (
        <div className="c4a-studio-share-notice">
          <span>
            {changed === 1
              ? `${nameOf(link.changed[0] ?? '') ?? 'An artboard'} changed.`
              : `${changed} artboards changed.`}{' '}
            The link still shows the earlier version.
          </span>
          {left.length ? (
            <button
              className="c4a-button c4a-button-primary"
              onClick={() => void send(left)}
              type="button"
            >
              Update link
            </button>
          ) : null}
        </div>
      ) : null}
      <p>
        {link.artboards.length === 1 ? '1 artboard' : `${link.artboards.length} artboards`}, updated{' '}
        {time(link.updatedAt)}
      </p>
      {account}
      <div className="c4a-studio-share-actions">
        <button className="c4a-button" onClick={() => void open(link.url)} type="button">
          Open link
        </button>
        <button
          className="c4a-button"
          onClick={() => {
            setChosen(left)
            setStep('choose')
          }}
          type="button"
        >
          Change artboards
        </button>
        <button
          className="c4a-button c4a-studio-share-stop"
          onClick={() => setStep('stop')}
          type="button"
        >
          Stop sharing
        </button>
      </div>
    </div>
  )
}

/** The Share button of the top right pill and its panel. */
export function ShareMenu({
  menu,
  ...panel
}: ShareProps & { menu: ReturnType<typeof usePopover> }) {
  return (
    <>
      <button
        aria-expanded={menu.open}
        aria-haspopup="dialog"
        className="c4a-tool c4a-studio-pill-button"
        data-tooltip="Share a link for review"
        onClick={() => menu.setOpen(!menu.open)}
        ref={menu.anchor as RefObject<HTMLButtonElement | null>}
        type="button"
      >
        <LinkIcon size={14} />
        Share
      </button>
      <Popover
        align="end"
        anchor={menu.anchor}
        className="c4a-studio-share-menu"
        label="Share"
        onOpenChange={menu.setOpen}
        open={menu.open}
        role="dialog"
      >
        <SharePanel {...panel} />
      </Popover>
    </>
  )
}
