import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'
import { setTitle, useData } from '@renshi/app'
import { Button } from '@renshi/ui'
import { ArrowLeftIcon, SparklesIcon } from 'lucide-react'
import { mail } from '../calls'
import { copyTime } from '../format'
import { conversationsText, queryPath } from './data'
import { RowStatus, useRowActions } from './list'
import { AgentPage, RowActions, RowsLoading, SetRow, useMailboxes, useOpenInMail } from './parts'

/**
 * `/set/:set`: Open in Mail from a page in the chat. Exactly the agent's set ("From the agent: 8 conversations", as of
 * when it was made), its drafts marked in place, a conversation gone since said so, and a bar back to the Inbox. A
 * conversation opens at its own path in Mail, its draft under it. Once the set expired, no such page (404).
 */
export function AgentSetPage() {
  const { set: id = '' } = useParams()
  const navigate = useNavigate()
  const open = useOpenInMail()
  const mailboxes = useMailboxes()
  const rows = useRowActions()
  const found = useData(() => Promise.resolve(mail.agentSet(id)), [id])
  const set = found.data
  useEffect(() => {
    if (set) setTitle(set.title || 'From the agent')
  }, [set])

  if (found.data === null) throw new Response(null, { status: 404 })
  const more = set ? set.count - set.items.length : 0
  return (
    <AgentPage label="Conversations from the agent" className="h-full min-h-0">
      <div className="flex min-h-11 flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b bg-agent/10 px-3 py-1.5">
        <SparklesIcon className="size-4 flex-none text-agent-text" />
        <span className="font-semibold">From the agent{set && `: ${conversationsText(set.count)}`}</span>
        {set && <span className="text-xs text-muted-foreground">as of {copyTime(set.createdAt)}</span>}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => navigate('/inbox')}>
          <ArrowLeftIcon data-icon="inline-start" />
          Back to Inbox
        </Button>
      </div>
      {found.error && !set ? (
        <p className="px-3 py-4 text-muted-foreground">{found.error}</p>
      ) : !set ? (
        <RowsLoading />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {set.title && <p className="border-b px-3 py-2 text-xs text-muted-foreground">{set.title}</p>}
          {set.items.map((item) => {
            const done = rows.done[item.thread]
            return (
              <SetRow
                key={`${item.account}:${item.thread}`}
                item={item}
                mailboxes={mailboxes}
                onOpen={() => open.conversation(item)}
                status={done && <RowStatus done={done} onUndo={() => void rows.undo(item)} />}
                actions={!item.gone && <RowActions item={item} onArchive={() => void rows.archive(item)} onRead={() => void rows.read(item)} onOpen={() => open.conversation(item)} />}
              />
            )
          })}
          {more > 0 && (
            <p className="flex items-center gap-1 px-3 py-3 text-xs text-muted-foreground">
              {more.toLocaleString('en-GB')} more
              {set.query && (
                <Button variant="link" size="inline-xs" onClick={() => navigate(queryPath(set.query!))}>
                  Show all in Mail
                </Button>
              )}
            </p>
          )}
        </div>
      )}
    </AgentPage>
  )
}
