import { useRef, useState } from 'react'
import type { ArtboardNode } from '../../protocol.js'
import { safeUrl } from '../../safe-url.js'
import { useCanvasHost } from '../host.js'
import { ImageIcon, LinkIcon, UploadIcon } from '../icons.js'
import type { ArtboardCommands } from '../types.js'
import { IconToggle, TextField } from './controls.js'

/**
 * Link destination of an element: a free address field and, when the app gives `pickLink`, a
 * button that opens its picker. The same field in the bubble and in the properties panel.
 */
export function LinkDestination({
  node,
  commands,
  title,
  placeholder,
  pickLabel,
}: {
  node: ArtboardNode
  commands: ArtboardCommands
  title: string
  placeholder: string
  pickLabel: string
}) {
  const { pickLink } = useCanvasHost()
  return (
    <div className="c4a-field-controls">
      <TextField
        onCommit={(next) => {
          // `javascript:` and `data:` do not get in: refused, the field goes back to its value.
          const href = safeUrl(next, 'link')
          if (href !== undefined) void commands.setAttribute(node.nodeId, 'href', href)
        }}
        placeholder={placeholder}
        title={title}
        value={node.attributes.href ?? ''}
      />
      {pickLink ? (
        <IconToggle
          label={pickLabel}
          onClick={() =>
            void pickLink({ tag: node.tag, attributes: node.attributes }).then((patch) => {
              if (patch) void commands.setAttributes(node.nodeId, patch)
            })
          }
        >
          <LinkIcon size={14} />
        </IconToggle>
      ) : null}
    </div>
  )
}

/**
 * An image URL with the app's library (`pickImage`) and upload (`uploadMedia`) when present.
 * `onChange` gets a safe `https:` URL only.
 */
export function ImageSourceField({
  value,
  title,
  libraryLabel,
  uploadLabel,
  onChange,
}: {
  value: string
  title: string
  libraryLabel: string
  uploadLabel: string
  onChange: (url: string) => void
}) {
  const { pickImage, uploadMedia } = useCanvasHost()
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const accept = (url: string | undefined) => {
    const safe = url ? safeUrl(url, 'image') : undefined
    if (safe) onChange(safe)
  }
  return (
    <div className="c4a-field-controls">
      <TextField onCommit={accept} placeholder="https://" title={title} value={value} />
      {pickImage ? (
        <IconToggle
          label={libraryLabel}
          onClick={() => void pickImage({ current: value }).then(accept)}
        >
          <ImageIcon size={14} />
        </IconToggle>
      ) : null}
      {uploadMedia ? (
        <>
          <IconToggle disabled={busy} label={uploadLabel} onClick={() => file.current?.click()}>
            <UploadIcon size={14} />
          </IconToggle>
          <input
            accept="image/*"
            hidden
            onChange={(event) => {
              const chosen = event.target.files?.[0]
              event.target.value = ''
              if (!chosen) return
              setBusy(true)
              void uploadMedia(chosen)
                .then(accept)
                .catch((error: unknown) => console.error('[canvas4agents] upload failed', error))
                .finally(() => setBusy(false))
            }}
            ref={file}
            type="file"
          />
        </>
      ) : null}
    </div>
  )
}
