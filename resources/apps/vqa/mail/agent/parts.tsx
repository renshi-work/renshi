import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { chat, useData } from '@renshi/app'
import { Button, cn, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Kbd, Skeleton, Spinner } from '@renshi/ui'
import { ArchiveIcon, MailOpenIcon, SquareArrowOutUpRightIcon } from 'lucide-react'
import { mail } from '../calls'
import { ComposeOutside } from '../compose/compose'
import { MailboxMark } from '../compose/mailbox-mark'
import { listTime } from '../format'
import { Tip } from '../parts'
import { conversationPath, type AccountView, type AgentSetItem } from '../types'

/**
 * What the chat's pages share (`/agent/*`, `/set/:set`): the compact frame (no `MailShell`: the page is as wide as the
 * chat, laid out by `@container` queries), the states before an answer, a conversation's row, and the ways to Mail.
 */

/** A chat page's box: its width is the chat's, its parts that start writing say to open Mail. */
export function AgentPage({ label, children, className, onKeyDown }: { label: string; children: ReactNode; className?: string; onKeyDown?: (e: KeyboardEvent) => void }) {
  return (
    <ComposeOutside>
      <section aria-label={label} className={cn('@container flex min-w-0 flex-col bg-background text-sm', className)} onKeyDown={onKeyDown}>
        {children}
      </section>
    </ComposeOutside>
  )
}

/** Opened elsewhere than in a chat: the page has no call to show. */
export function NotInChat() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>This page shows in a chat</EmptyTitle>
        <EmptyDescription>It shows what Mail’s tools gave the agent there.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

/** The tool is still at work, or failed (Renshi's row says why). */
export function CallState({ failed, label }: { failed?: boolean; label: string }) {
  return (
    <div className="flex min-h-10 items-center gap-2 px-3 text-muted-foreground">
      {failed ? <span>Mail could not answer: the call failed.</span> : <Spinner />}
      {!failed && <span>{label}</span>}
    </div>
  )
}

/** Rows while the set loads. */
export function RowsLoading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2 p-3" aria-busy>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  )
}

/** The mailboxes, by id, when there are several (a row then shows its initial); empty with one. */
export function useMailboxes(): Map<string, AccountView> {
  const accounts = useData(() => Promise.resolve(mail.accountsView()), [])
  const list = accounts.data ?? []
  return new Map(list.length > 1 ? list.map((a) => [a.id, a]) : [])
}

/** The mailbox's mark of a row, when there are several. */
export function RowMailbox({ mailboxes, account }: { mailboxes: Map<string, AccountView>; account: string }) {
  const box = mailboxes.get(account)
  if (!box) return null
  return <MailboxMark label={box.name.trim() || box.address} color={box.color} />
}

/** Opens one conversation in Mail: the page leaves the chat, and Renshi shows Mail at that path beside it. */
export function useOpenInMail() {
  const navigate = useNavigate()
  return {
    conversation: (item: Pick<AgentSetItem, 'thread' | 'account'>) => navigate(conversationPath({ box: 'inbox', account: item.account }, item.thread)),
    set: (id: string) => navigate(`/set/${encodeURIComponent(id)}`)
  }
}

/** "Open in Mail": the whole set, in Mail beside the chat. */
export function OpenInMailButton({ onClick, size = 'sm' }: { onClick: () => void; size?: 'sm' | 'xs' }) {
  return (
    <Button variant="ghost" size={size} className="text-muted-foreground" onClick={onClick}>
      <SquareArrowOutUpRightIcon data-icon="inline-start" />
      Open in Mail
    </Button>
  )
}

/** A key and what it does, in the hints under a card: "⌘↵ send". */
export function KeyHint({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1">
      <Kbd>{keys}</Kbd>
      {children}
    </span>
  )
}

/** "Draft ready": the agent's draft waits in Drafts. */
export function DraftChip() {
  return <span className="flex-none rounded-sm bg-agent px-1.5 text-xs leading-5 font-medium text-agent-foreground">Draft ready</span>
}

/**
 * One conversation of an agent's set: its mailbox, who, the subject and how it starts, when; "Draft ready" while its
 * draft waits; dimmed with "No longer in this mailbox" once gone. `actions` show on hover (always when focused within).
 */
export function SetRow({
  item,
  mailboxes,
  actions,
  status,
  onOpen
}: {
  item: AgentSetItem
  mailboxes: Map<string, AccountView>
  actions?: ReactNode
  /** What was just done to it ("Archived"), in the actions' place. */
  status?: ReactNode
  onOpen?: () => void
}) {
  const quiet = item.gone ? 'text-muted-foreground' : ''
  return (
    <div className={cn('group/row relative flex min-h-11 items-center gap-2 border-b px-3 py-1.5 last:border-b-0 hover:bg-muted/50', item.gone && 'opacity-60')}>
      <span className="flex w-2 flex-none justify-center">
        {item.unread && !item.gone && (
          <span className="size-2 rounded-full bg-primary">
            <span className="sr-only">Unread</span>
          </span>
        )}
      </span>
      <RowMailbox mailboxes={mailboxes} account={item.account} />
      <button
        type="button"
        disabled={!onOpen || item.gone}
        className="flex min-w-0 flex-1 cursor-default flex-col gap-0.5 text-left focus-visible:outline-none @lg:flex-row @lg:items-center @lg:gap-3"
        onClick={onOpen}
      >
        <span className={cn('truncate @lg:w-34 @lg:flex-none', item.unread ? 'font-semibold' : quiet)}>{item.people || 'No one'}</span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          <span className={cn('flex-none truncate', item.unread && 'font-medium', quiet)}>{item.subject.trim() || 'No subject'}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.gone ? 'No longer in this mailbox' : item.snippet}</span>
        </span>
      </button>
      {item.draft && item.state === 'open' && !item.gone && <DraftChip />}
      {status ?? (
        <>
          <span className={cn('flex-none text-xs text-muted-foreground tabular-nums', actions && 'group-focus-within/row:hidden group-hover/row:hidden')}>{listTime(item.at)}</span>
          {actions && <span className="hidden flex-none items-center gap-0.5 group-focus-within/row:flex group-hover/row:flex">{actions}</span>}
        </>
      )}
    </div>
  )
}

/** The hover actions of a row: Archive, Mark as read, Open. */
export function RowActions({ item, onArchive, onRead, onOpen }: { item: AgentSetItem; onArchive: () => void; onRead: () => void; onOpen: () => void }) {
  return (
    <>
      <Tip label="Archive">
        <Button variant="ghost" size="icon-xs" aria-label="Archive" onClick={onArchive}>
          <ArchiveIcon />
        </Button>
      </Tip>
      {item.unread && (
        <Tip label="Mark as read">
          <Button variant="ghost" size="icon-xs" aria-label="Mark as read" onClick={onRead}>
            <MailOpenIcon />
          </Button>
        </Tip>
      )}
      <Button variant="ghost" size="xs" onClick={onOpen}>
        Open
      </Button>
    </>
  )
}

/** Tells the agent what the page shows now (`chat.setContext`), when it changes. */
export function useModelContext(text: string | undefined) {
  const told = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!text || told.current === text) return
    told.current = text
    chat.setContext(text)
  }, [text])
}
