import type { MouseEvent } from 'react'
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, StatusDot, toast, ViewLayoutSection } from '@renshi/ui'
import { openSession, server, useData, useProjects, useSessions } from '@renshi/app'
import { PlusIcon, XIcon } from 'lucide-react'
import type { Issue } from './data'
import { Picker } from './parts'

type Session = ReturnType<typeof useSessions>[number]

/** The sessions linked to each issue (its id), the latest link first; one deleted in Renshi is gone from here too. */
export function useIssueSessions(): Map<string, Session[]> {
  const links = useData<{ issueId: string; sessionId: string }[]>(() => server.sessionLinks())
  const sessions = new Map(useSessions().map((s) => [s.id, s]))
  const byIssue = new Map<string, Session[]>()
  for (const { issueId, sessionId } of links.data ?? []) {
    const session = sessions.get(sessionId)
    if (session) byIssue.set(issueId, [...(byIssue.get(issueId) ?? []), session])
  }
  return byIssue
}

const run = (change: Promise<unknown>) => change.catch((e: any) => toast.error(e.message ?? String(e)))

/** As in Renshi's sidebar: green when it finished and was not looked at yet, else grey. */
const Dot = ({ session }: { session: Session }) => <StatusDot status={session.status === 'idle' && !session.unread ? 'off' : session.status} />

/** In the list: the session linked to an issue, or how many there are. */
export function SessionsButton({ linked }: { linked: Session[] }) {
  const stop = (e: MouseEvent) => e.stopPropagation()
  if (!linked.length) return null
  if (linked.length === 1)
    return (
      <Button
        size="xs"
        variant="ghost"
        onClick={(e) => {
          stop(e)
          openSession(linked[0].id)
        }}
      >
        <Dot session={linked[0]} />
        <span className="max-w-40 truncate">{linked[0].title}</span>
      </Button>
    )
  const busy = linked.find((s) => s.status === 'waiting') ?? linked.find((s) => s.status === 'running') ?? linked[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="xs" variant="ghost" onClick={stop}>
          <Dot session={busy} />
          {linked.length} sessions
        </Button>
      </DropdownMenuTrigger>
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

/** On the issue's page: its sessions, and + to link others. */
export function SessionsSection({ issue, linked }: { issue: Issue; linked: Session[] }) {
  const sessions = useSessions()
  const projects = useProjects()
  const ids = linked.map((s) => s.id)
  const change = (value: string | string[]) => {
    const next = value as string[]
    for (const id of next) if (!ids.includes(id)) void run(server.linkSession(issue.id, id))
    for (const id of ids) if (!next.includes(id)) void run(server.unlinkSession(issue.id, id))
  }
  return (
    <ViewLayoutSection
      title="Sessions"
      action={
        <Picker
          options={sessions.map((s) => ({ value: s.id, label: s.title, icon: <Dot session={s} /> }))}
          value={ids}
          multi
          onChange={change}
          placeholder="Link session…"
          align="end"
        >
          <Button size="icon-xs" variant="ghost" aria-label="Link session">
            <PlusIcon />
          </Button>
        </Picker>
      }
    >
      {linked.map((s) => (
        <div key={s.id} className="group flex items-center gap-1">
          <Button size="sm" variant="ghost" className="min-w-0 flex-1 justify-start" onClick={() => openSession(s.id)}>
            <Dot session={s} />
            <span className="truncate">{s.title}</span>
            <span className="ml-auto max-w-24 shrink-0 truncate pl-2 text-xs text-muted-foreground">{projects.find((p) => p.path === s.project)?.name}</span>
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Unlink ${s.title}`}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => void run(server.unlinkSession(issue.id, s.id))}
          >
            <XIcon />
          </Button>
        </div>
      ))}
    </ViewLayoutSection>
  )
}
