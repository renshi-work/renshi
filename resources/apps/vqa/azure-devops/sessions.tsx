import type { MouseEvent } from 'react'
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, StatusDot, toast, ViewLayoutSection } from '@renshi/ui'
import { openSession, server, useData, useProjects, useSessions } from '@renshi/app'
import { PlusIcon, XIcon } from 'lucide-react'
import { Picker } from './parts'
import type { WorkItem } from './types'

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

const run = (change: Promise<unknown>) => change.catch((e: unknown) => toast.error(e instanceof Error ? e.message : String(e)))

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

/** On the work item's page: its sessions, and + to link others. */
export function SessionsSection({ item, linked }: { item: WorkItem; linked: Session[] }) {
  const sessions = useSessions()
  const projects = useProjects()
  const ids = linked.map((s) => s.id)
  const change = (next: string[]) => {
    for (const id of next) if (!ids.includes(id)) void run(server.linkSession(String(item.id), id))
    for (const id of ids) if (!next.includes(id)) void run(server.unlinkSession(String(item.id), id))
  }
  return (
    <ViewLayoutSection
      title="Sessions"
      action={
        <Picker options={sessions.map((s) => ({ value: s.id, label: s.title, icon: <Dot session={s} /> }))} value={ids} multi onChange={change} placeholder="Link session…" align="end">
          <Button size="icon-xs" variant="ghost" aria-label="Link session">
            <PlusIcon />
          </Button>
        </Picker>
      }
    >
      {linked.map((s) => (
        <div key={s.id} className="group flex items-center gap-1">
          <Button size="sm" variant="ghost" className="-ml-2.5 min-w-0 flex-1 justify-start font-normal" onClick={() => openSession(s.id)}>
            <Dot session={s} />
            <span className="truncate">{s.title}</span>
            <span className="ml-auto max-w-24 shrink-0 truncate pl-2 text-xs text-muted-foreground">{projects.find((p) => p.path === s.project)?.name}</span>
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Unlink ${s.title}`}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => void run(server.unlinkSession(String(item.id), s.id))}
          >
            <XIcon />
          </Button>
        </div>
      ))}
    </ViewLayoutSection>
  )
}
