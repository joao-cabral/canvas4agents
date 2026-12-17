import { useEffect, useRef, useState } from 'react'

type PasteDialogProps = {
  open: boolean
  onClose: () => void
  onAdd: (name: string, html: string) => void
}

const titleOf = (html: string) =>
  /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() || undefined

/** Paste HTML or open an .html file; it becomes a new artboard. */
export function PasteDialog({ open, onClose, onAdd }: PasteDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [html, setHtml] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])

  const reset = () => {
    setName('')
    setHtml('')
  }

  const openFile = async (file: File | undefined) => {
    if (!file) return
    setHtml(await file.text())
    if (!name) setName(file.name.replace(/\.html?$/i, ''))
  }

  return (
    <dialog className="demo-dialog" onClose={onClose} ref={dialog}>
      <form
        method="dialog"
        onSubmit={(event) => {
          if (!html.trim()) {
            event.preventDefault()
            return
          }
          onAdd(name.trim() || titleOf(html) || 'Pasted page', html)
          reset()
        }}
      >
        <h2>Add your HTML</h2>
        <p>
          It runs in a sandboxed iframe with no access to this page. Nothing leaves your browser.
        </p>
        <label>
          Name
          <input
            onChange={(event) => setName(event.target.value)}
            placeholder={titleOf(html) ?? 'Pasted page'}
            value={name}
          />
        </label>
        <label>
          HTML
          <textarea
            onChange={(event) => setHtml(event.target.value)}
            placeholder="<!DOCTYPE html>…"
            rows={12}
            spellCheck={false}
            value={html}
          />
        </label>
        <div className="demo-dialog-actions">
          <label className="demo-file">
            Open .html file
            <input
              accept=".html,.htm,text/html"
              onChange={(event) => void openFile(event.target.files?.[0])}
              type="file"
            />
          </label>
          <span className="demo-spacer" />
          <button
            onClick={() => {
              reset()
              onClose()
            }}
            type="button"
          >
            Cancel
          </button>
          <button className="demo-primary" disabled={!html.trim()} type="submit">
            Add artboard
          </button>
        </div>
      </form>
    </dialog>
  )
}
