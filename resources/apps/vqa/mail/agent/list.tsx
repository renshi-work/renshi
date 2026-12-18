import { useState } from 'react'
import { chat, useData, useToolCall } from '@renshi/app'
import { Button, toast } from '@renshi/ui'
import { PenLineIcon } from 'lucide-react'
import { mail } from '../calls'
import { said } from '../compose/context'
import { mailboxLabel, type Action, type AgentSet, type AgentSetItem } from '../types'
import { conversationsText, listContext, savedSet, setIdOf } from './data'
import { AgentPage, CallState, NotInChat, RowActions, RowsLoading, SetRow, useMailboxes, useModelContext, useOpenInMail } from './parts'
import { pageReads, undoOf } from './tools'

/**
 * `/agent/list`, the page of `search_mail` in the chat ("Conversations"): the conversations the agent found, compact,
 * an action on each row (Archive, Mark as read, Open) and Draft the replies; Open in Mail, for the whole set, is the tool
 * answer's button in Renshi's header. Drawn from the call's saved data and the set as Mail keeps it now (`agentSet`):
 * the tool never runs again.
 */
export function AgentListPage() {
  const call = useToolCall()
  if (!call) return <NotInChat />
  const id = setIdOf(call.data)
  if (!id) return <CallState failed={call.status === 'failed'} label="Searching…" />
  return <ConversationsCard id={id} saved={savedSet(call.data)} />
}

/** The set as Mail has it now; the saved one when it expired (null) or while it loads. */
export function useAgentSet(id: string, saved?: AgentSet) {
  const live = useData(() => pageReads.set(id), [id])
  return { set: live.data ?? saved, expired: live.data === null, loading: live.loading && !live.data && !saved, error: live.error, reload: live.reload }
}

/** What the user did to a row from a page (Archive, Mark as read), shown in its place, with Undo. */
export interface RowDone {
  said: string
  undo?: string
  /** The words for the agent: "archived". */
  verb: string
}

/**
 * A row's own actions, on the server at once (the user pressed them): their outcome by conversation. Archive takes the
 * conversation out of the place the set was searched in (the Inbox for a search everywhere or a review).
 */
export function useRowActions(set?: AgentSet) {
  const [done, setDone] = useState<Record<string, RowDone>>({})
  const from = set?.query && !set.query.everywhere ? set.query.place : undefined
  const act = async (item: AgentSetItem, action: Action, verb: string) => {
    try {
      const result = await mail.actOnConversations([item.thread], action, from)
      setDone((d) => ({ ...d, [item.thread]: { said: result.said, undo: undoOf(result), verb } }))
    } catch (err) {
      toast.error(said(err))
    }
  }
  const undo = async (item: AgentSetItem) => {
    const token = done[item.thread]?.undo
    if (!token) return
    try {
      await mail.undo(token)
      setDone(({ [item.thread]: _, ...rest }) => rest)
    } catch (err) {
      toast.error(said(err))
    }
  }
  return {
    done,
    archive: (item: AgentSetItem) => act(item, { kind: 'archive' }, 'Archived'),
    read: (item: AgentSetItem) => act(item, { kind: 'read', read: true }, 'Marked as read'),
    undo
  }
}

/** A row's outcome in its actions' place: "Archived · Undo". */
export function RowStatus({ done, onUndo }: { done: RowDone; onUndo: () => void }) {
  return (
    <span className="flex flex-none items-center gap-1 text-xs text-muted-foreground">
      {done.said}
      {done.undo && (
        <Button variant="link" size="inline-xs" onClick={onUndo}>
          Undo
        </Button>
      )}
    </span>
  )
}

function ConversationsCard({ id, saved }: { id: string; saved?: AgentSet }) {
  const { set, expired, loading } = useAgentSet(id, saved)
  const mailboxes = useMailboxes()
  const open = useOpenInMail()
  const rows = useRowActions(set)
  const items = set?.items ?? []
  useModelContext(
    set &&
      listContext(
        set.count,
        items.flatMap((item) => (rows.done[item.thread] ? [{ subject: item.subject, said: rows.done[item.thread].verb }] : []))
      )
  )

  if (loading) return <RowsLoading />
  if (!set) return <CallState failed label="" />
  const accounts = new Set(items.map((i) => i.account))
  const single = accounts.size === 1 ? mailboxes.get([...accounts][0]) : undefined
  const more = set.count - items.length
  const toAnswer = items.filter((i) => !i.gone && i.state === 'open').length
  const note = expired ? 'This list is no longer kept in Mail.' : more > 0 ? `${more.toLocaleString('en-GB')} more in Mail` : ''
  const draftable = set.kind === 'list' && toAnswer > 0 && !expired

  return (
    <AgentPage label="Conversations">
      <header className="flex min-h-10 flex-wrap items-center gap-x-2 border-b px-3 py-2">
        <span className="font-semibold">{conversationsText(set.count)}</span>
        <span className="min-w-0 truncate text-muted-foreground">
          {set.title}
          {single && ` · ${mailboxLabel(single)}`}
        </span>
      </header>
      {items.length ? (
        <div className="flex flex-col">
          {items.map((item) => {
            const done = rows.done[item.thread]
            return (
              <SetRow
                key={`${item.account}:${item.thread}`}
                item={item}
                mailboxes={mailboxes}
                onOpen={() => open.conversation(item)}
                status={done && <RowStatus done={done} onUndo={() => void rows.undo(item)} />}
                actions={
                  !item.gone && (
                    <RowActions item={item} onArchive={() => void rows.archive(item)} onRead={() => void rows.read(item)} onOpen={() => open.conversation(item)} />
                  )
                }
              />
            )
          })}
        </div>
      ) : (
        <p className="px-3 py-4 text-muted-foreground">Nothing matched.</p>
      )}
      {(note || draftable) && (
        <footer className="flex min-h-11 flex-wrap items-center gap-2 border-t px-3 py-1.5">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{note}</span>
          {draftable && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void chat.send(`Draft the replies to ${toAnswer === 1 ? 'this conversation' : `these ${toAnswer} conversations`}.`).catch((err: unknown) => toast.error(said(err)))}
            >
              <PenLineIcon data-icon="inline-start" />
              Draft the replies
            </Button>
          )}
        </footer>
      )}
    </AgentPage>
  )
}
