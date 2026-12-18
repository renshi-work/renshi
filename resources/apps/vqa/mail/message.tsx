import { useState, type ReactNode } from 'react'
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  Skeleton,
  toast
} from '@renshi/ui'
import { useQuery } from '@renshi/app'
import { ChevronDownIcon, ChevronUpIcon, DownloadIcon, ForwardIcon, MailIcon, MoreHorizontalIcon, PaperclipIcon, PencilIcon, ReplyAllIcon, ReplyIcon, Trash2Icon } from 'lucide-react'
import { Attachments } from './attachments'
import { mail } from './calls'
import { useCompose } from './compose/compose'
import { fullDate, messageTime, recipientsLine } from './format'
import { ProblemAlert } from './parts'
import { BodyView, download } from './reading'
import { useMail } from './shell'
import { personLine, personName, type DraftKind, type MessageView } from './types'

/** One message of the open conversation: a line when closed (`MessageLine`), whole when open (`OpenMessage`). */

/** An earlier message: who, how it starts, when. A press opens it. */
export function MessageLine({ message, onOpen }: { message: MessageView; onOpen: () => void }) {
  return (
    <article data-message={message.id} className="border-t">
      <button
        type="button"
        aria-expanded={false}
        className="flex w-full items-baseline gap-3 py-2.5 text-left text-sm hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={onOpen}
      >
        <span className="w-37 shrink-0 truncate font-medium">{message.mine ? 'You' : personName(message.from)}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {message.draft && <span className="font-medium text-foreground">{message.sending ? 'Sending… ' : 'Draft '}</span>}
          {message.snippet}
        </span>
        {message.attachments && <PaperclipIcon className="size-3 shrink-0 self-center text-muted-foreground" aria-label="Attachments" />}
        <time className="shrink-0 text-xs text-muted-foreground tabular-nums">{messageTime(message.at)}</time>
      </button>
    </article>
  )
}

/** "Show 10 earlier messages". */
export function Fold({ count, onOpen }: { count: number; onOpen: () => void }) {
  return (
    <div className="border-t py-1.5">
      <Button variant="ghost" size="sm" className="w-full justify-start px-0 text-muted-foreground" onClick={onOpen}>
        <ChevronDownIcon data-icon="inline-start" />
        Show {count} earlier messages
      </Button>
    </div>
  )
}

/** Who a message went to, in full (`ConvDetails`). */
function Details({ message }: { message: MessageView }) {
  const rows: [string, string][] = [
    ['From', personLine(message.from)],
    ...(message.to.length ? [['To', message.to.map(personLine).join(', ')] as [string, string]] : []),
    ...(message.cc.length ? [['Cc', message.cc.map(personLine).join(', ')] as [string, string]] : []),
    ...(message.bcc.length ? [['Bcc', message.bcc.map(personLine).join(', ')] as [string, string]] : []),
    ...(message.replyTo.length ? [['Reply to', message.replyTo.map(personLine).join(', ')] as [string, string]] : []),
    ['Date', fullDate(message.at)],
    ['Folder', message.folder]
  ]
  return (
    <dl className="mt-1.5 flex flex-col gap-0.5 rounded-lg bg-muted px-3 py-2.5 text-xs">
      {rows.map(([label, value]) => (
        <div key={label} className="flex gap-2">
          <dt className="w-14 shrink-0 text-muted-foreground-strong">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The open message: who, when, its ⋯, whom it went to, the body, its attachments; `below` under it (the reply row). */
export function OpenMessage({ message, thread, subject, me, below }: { message: MessageView; thread: string; subject: string; me?: string; below?: ReactNode }) {
  const m = useMail()
  const compose = useCompose()
  const [details, setDetails] = useState(false)
  const body = useQuery(() => mail.body(message.id), [message.id], { key: 'mail-body' })
  const reply = (kind: Exclude<DraftKind, 'new'>) => compose.reply(kind, message.id, thread)
  const one = (what: 'unreadFromHere' | 'delete') =>
    mail.actOnOne(message.id, what).then(
      (done) => toast(done.said, done.undo ? { action: { label: 'Undo', onClick: () => void mail.undo(done.undo!).then(() => m.sync()) } } : undefined),
      (err: unknown) => toast.error(what === 'delete' ? 'Could not delete the message' : 'Could not mark it as unread', { description: err instanceof Error ? err.message : String(err) })
    )
  const name = personName(message.from)
  return (
    <article data-message={message.id} className="flex flex-col gap-3.5 border-t pt-3.5 pb-1">
      <div className="flex flex-col gap-0.5">
        <div className="flex min-h-6 items-center gap-2">
          <span className="max-w-2/3 shrink-0 truncate font-semibold">{name}</span>
          {message.draft && <Badge variant="secondary">{message.sending ? 'Sending…' : 'Draft'}</Badge>}
          {message.from.name?.trim() ? <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{message.from.address}</span> : <span className="flex-1" />}
          <time className="shrink-0 text-xs text-muted-foreground tabular-nums" title={fullDate(message.at)}>
            {messageTime(message.at)}
          </time>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="More for this message">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              {!message.draft && (
                <>
                  <DropdownMenuItem onSelect={() => reply('reply')}>
                    <ReplyIcon />
                    Reply
                    <DropdownMenuShortcut>R</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => reply('replyAll')}>
                    <ReplyAllIcon />
                    Reply all
                    <DropdownMenuShortcut>A</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => reply('forward')}>
                    <ForwardIcon />
                    Forward
                    <DropdownMenuShortcut>F</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void one('unreadFromHere')}>
                    <MailIcon />
                    Mark as unread from here
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem onSelect={() => void download(message.id)}>
                <DownloadIcon />
                Download message
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => void one('delete')}>
                <Trash2Icon />
                Delete this message
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <button
          type="button"
          aria-expanded={details}
          className="flex max-w-full items-center gap-1 text-left text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onClick={() => setDetails(!details)}
        >
          <span className="truncate">{recipientsLine(message, me)}</span>
          {details ? <ChevronUpIcon className="size-3 shrink-0" /> : <ChevronDownIcon className="size-3 shrink-0" />}
        </button>
        {details && <Details message={message} />}
      </div>
      {body.error ? (
        <ProblemAlert
          title="Could not open this message"
          description={body.error}
          action={
            <Button size="sm" variant="outline" onClick={() => body.reload()}>
              Try again
            </Button>
          }
        />
      ) : !body.data ? (
        <div aria-hidden className="flex flex-col gap-3">
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-full" />
          <Skeleton className="h-3.5 w-3/5" />
        </div>
      ) : (
        <>
          <BodyView id={message.id} body={body.data} sender={message.from.address} />
          {body.data.attachments.length > 0 && <Attachments messageId={message.id} list={body.data.attachments} subject={subject} />}
        </>
      )}
      {message.draft && message.sending ? (
        <p className="text-sm text-muted-foreground">Sending…</p>
      ) : message.draft && (
        <div className="flex">
          <Button variant="outline" onClick={() => compose.editDraft(message.id)}>
            <PencilIcon data-icon="inline-start" />
            Edit draft
          </Button>
        </div>
      )}
      {below}
    </article>
  )
}
