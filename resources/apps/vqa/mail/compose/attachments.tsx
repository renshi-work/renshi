import type { ReactNode } from 'react'
import { FileTextIcon, ImageIcon, RotateCwIcon, XIcon } from 'lucide-react'
import { Button, cn, Progress, Spinner } from '@renshi/ui'
import type { DraftAttachment } from '../types'
import { useWriter, type Upload, type Writing } from './context'
import { sizeText } from './people'

/**
 * A draft's files: added, being added, unreadable, too large. Under a reply they are chips; in a window, rows under the
 * text. Names are other people's text (a forward's files): shown as text, never as HTML.
 */

const MB = 1024 * 1024

/** What a refused or pending file says beside its name. */
function uploadLine(u: Upload): string {
  if (u.state === 'tooLarge') return `${sizeText(u.file.size)}. This server takes 25 MB a message`
  if (u.state === 'unreadable') return 'Could not be read'
  if (u.state === 'adding') return 'Adding…'
  return `Adding, ${Math.round((u.read ?? 0) / MB)} of ${sizeText(u.file.size)}`
}

const bad = (u: Upload) => u.state === 'tooLarge' || u.state === 'unreadable'

/** Chips, under a reply's text. */
export function AttachmentChips({ item }: { item: Writing }) {
  const w = useWriter()
  const id = item.draft.id
  if (!item.draft.attachments.length && !item.uploads.length) return null
  return (
    <ul aria-label="Attachments" className="flex flex-wrap items-center gap-2">
      {item.draft.attachments.map((a) => (
        <li key={a.id} className="inline-flex h-6 max-w-full items-center gap-1 rounded-md bg-muted pr-0.5 pl-2 text-xs font-medium">
          <span className="truncate">{a.name}</span>
          <span className="flex-none text-muted-foreground">· {sizeText(a.size)}</span>
          <Button variant="ghost" size="icon-2xs" aria-label={`Remove ${a.name}`} onClick={() => w.removeAttachment(id, a.id)}>
            <XIcon />
          </Button>
        </li>
      ))}
      {item.uploads.map((u) => (
        <li
          key={u.key}
          title={u.why}
          className={cn('inline-flex h-6 max-w-full items-center gap-1 rounded-md bg-muted pr-0.5 pl-2 text-xs font-medium', bad(u) && 'bg-destructive/10 text-destructive')}
        >
          {!bad(u) && <Spinner className="size-3" />}
          <span className="truncate">{u.file.name}</span>
          <span className={cn('flex-none font-normal', !bad(u) && 'text-muted-foreground')}>· {uploadLine(u)}</span>
          {u.state === 'unreadable' && (
            <Button variant="ghost" size="icon-2xs" aria-label={`Try ${u.file.name} again`} onClick={() => w.retryUpload(id, u.key)}>
              <RotateCwIcon />
            </Button>
          )}
          <Button variant="ghost" size="icon-2xs" aria-label={`Remove ${u.file.name}`} onClick={() => w.dropUpload(id, u.key)}>
            <XIcon />
          </Button>
        </li>
      ))}
    </ul>
  )
}

const iconOf = (type: string) => (type.startsWith('image/') || type.startsWith('video/') ? ImageIcon : FileTextIcon)

/** Rows, in a window under the text (`NewFull`). */
export function AttachmentRows({ item }: { item: Writing }) {
  const w = useWriter()
  const id = item.draft.id
  if (!item.draft.attachments.length && !item.uploads.length) return null
  return (
    <ul aria-label="Attachments" className="mx-3 mb-3 flex flex-none flex-col divide-y rounded-lg border">
      {item.draft.attachments.map((a: DraftAttachment) => (
        <Row key={a.id} name={a.name} type={a.type} onRemove={() => w.removeAttachment(id, a.id)}>
          {sizeText(a.size)}
        </Row>
      ))}
      {item.uploads.map((u) => (
        <Row key={u.key} name={u.file.name} type={u.file.type} bad={bad(u)} onRemove={() => w.dropUpload(id, u.key)}>
          {u.state === 'reading' && <Progress value={u.file.size ? ((u.read ?? 0) / u.file.size) * 100 : 0} className="w-24 flex-none" />}
          {u.state === 'adding' && <Spinner className="size-3" />}
          <span className="truncate" title={u.why}>
            {uploadLine(u)}
          </span>
          {u.state === 'unreadable' && (
            <Button variant="outline" size="xs" onClick={() => w.retryUpload(id, u.key)}>
              Try again
            </Button>
          )}
        </Row>
      ))}
    </ul>
  )
}

function Row({ name, type, bad: refused, onRemove, children }: { name: string; type: string; bad?: boolean; onRemove: () => void; children: ReactNode }) {
  const Icon = iconOf(type)
  return (
    <li className="flex min-h-9 items-center gap-2.5 py-1 pr-1.5 pl-3">
      <Icon className={cn('size-4 flex-none', refused ? 'text-destructive' : 'text-muted-foreground')} />
      <span className="max-w-1/2 flex-none truncate text-sm font-medium">{name}</span>
      <span className={cn('flex min-w-0 flex-1 items-center gap-2 text-xs', refused ? 'text-destructive' : 'text-muted-foreground')}>{children}</span>
      <Button variant="ghost" size="icon-xs" className="text-muted-foreground" aria-label={`Remove ${name}`} onClick={onRemove}>
        <XIcon />
      </Button>
    </li>
  )
}
