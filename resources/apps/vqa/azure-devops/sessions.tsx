import type { MouseEvent } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, StatusDot } from '@renshi/ui'
import { openSession, server, useData, useSessions } from '@renshi/app'
import { Button } from './ui'

export type Session = ReturnType<typeof useSessions>[number]

/** The sessions linked to each work item (its id), the latest link first; one deleted in Renshi is gone from here too. */
export function useItemSessions(): Map<string, Session[]> {
  const links = useData(() => server.sessionLinks() as Promise<{ itemId: string; sessionId: string }[]>)
  const sessions = new Map(useSessions().map((s) => [s.id, s]))
  const byItem = new Map<string, Session[]>()
  for (const { itemId, sessionId } of links.data ?? []) {
    const session = sessions.get(sessionId)
    if (session) byItem.set(itemId, [...(byItem.get(itemId) ?? []), session])
  }
  return byItem
}

/** As in Renshi's sidebar: green when it finished and was not looked at yet, else grey. */
const Dot = ({ session }: { session: Session }) => <StatusDot status={session.status === 'idle' && !session.unread ? 'off' : session.status} />

/** On a row or a card: the session working on the work item, or how many do. `small`: only its dot. */
export function SessionsMark({ linked, small }: { linked: Session[] | undefined; small?: boolean }) {
  if (!linked?.length) return null
  const stop = (e: MouseEvent) => e.stopPropagation()
  const first = linked.find((s) => s.status === 'waiting') ?? linked.find((s) => s.status === 'running') ?? linked[0]
  const button = (
    <Button
      size={small ? 'icon-xs' : 'xs'}
      variant="ghost"
      className="font-normal text-muted-foreground"
      aria-label={small ? (linked.length > 1 ? `${linked.length} sessions` : linked[0].title) : undefined}
      onClick={(e) => {
        stop(e)
        if (linked.length === 1) openSession(first.id)
      }}
    >
      <Dot session={first} />
      {!small && <span className="max-w-40 truncate">{linked.length > 1 ? `${linked.length} sessions` : first.title}</span>}
    </Button>
  )
  if (linked.length === 1) return button
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" onClick={stop}>
        {linked.map((s) => (
          <DropdownMenuItem key={s.id} onSelect={() => openSession(s.id)}>
            <Dot session={s} />
            <span className="truncate">{s.title}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
