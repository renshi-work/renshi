import { useEffect, useRef, useState } from 'react'
import { GlobeIcon, SearchIcon, XIcon } from 'lucide-react'
import type { BrowserId } from '../../../shared/core/ids'
import type { HistoryDeletion, HistoryScope, HistoryVisit } from '../shared'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyHeader, EmptyTitle } from '@renshi/design/components/empty'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { useProjects } from '@/hooks/use-projects'
import { dayLabel, siteIcon, visitsByDay, visitTime } from './browser-history'
import { displayUrl } from './browser-suggestions'
import { isMac } from '@/lib/platform'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { browsersClient } from './client'


/**
 * History, over the page of the browser it is about (⌘Y): a search row like Find (field, the scope: this project or
 * All projects, Clear all…, close), then the visits by day, newest first. A click loads the page in the current tab
 * and closes History, ⌘-click opens it in a new tab behind; a row's × and a day's "Clear day" show on hover or focus.
 * The agent's visits carry its dot. A Private browser's history is its project's alone: no scope control.
 */
export function BrowserHistoryView({
  browserId,
  owner,
  project,
  projectName,
  container,
  onOpen,
  onClose
}: {
  browserId: BrowserId
  /** Whose history it is, for the clear confirmation: an identity's name, or null for Private browsers. */
  owner: string | null
  project: string
  projectName: string
  /** The workspace: the confirmation stays inside it. */
  container: HTMLElement | null
  onOpen: (url: string, newTab: boolean) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<HistoryScope>('project')
  const [data, setData] = useState<{ visits: HistoryVisit[]; favicons: Record<string, string> } | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const opened = useRef(true)
  const projects = useProjects()
  const projectLabel = (path: string) => projects.find((p) => p.path === path)?.name ?? path.split(/[\\/]/).filter(Boolean).pop() ?? path
  useOverlayHold(confirming)

  // Read again on every change: typing (after a pause), the scope, any history change (a visit, a deletion).
  const [revision, setRevision] = useState(0)
  useEffect(() => browsersClient.on('history', () => setRevision((r) => r + 1)), [])
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(
      () => {
        const first = opened.current
        opened.current = false
        void browsersClient.historyVisits(browserId, scope, query, first).then(
          (result) => !cancelled && setData(result),
          (err) => !cancelled && setError(errorMessage(err))
        )
      },
      query ? 150 : 0
    )
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [browserId, scope, query, revision])

  useEffect(() => field.current?.focus(), [])

  const remove = (deletion: HistoryDeletion) => {
    setError('')
    browsersClient.historyDelete(browserId, scope, deletion).catch((err) => setError(errorMessage(err)))
  }

  const days = data ? visitsByDay(data.visits) : []
  const whose = owner ? `${owner}'s history` : 'Private history'
  const where = scope === 'all' ? 'every project' : projectName

  return (
    <div
      className="absolute inset-0 z-10 flex flex-col bg-background"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !confirming) {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div className="flex h-9 shrink-0 items-center gap-1.5 border-b px-2">
        <div className="relative flex h-7 min-w-0 flex-1 items-center">
          <SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
          <input
            ref={field}
            aria-label="Search history"
            placeholder="Search history"
            spellCheck={false}
            value={query}
            className="size-full min-w-0 rounded-md bg-muted/60 pr-2 pl-7 text-xs outline-none placeholder:text-muted-foreground focus-visible:bg-background focus-visible:ring-3 focus-visible:ring-ring/50"
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {owner && (
          <Select value={scope} onValueChange={(v) => setScope(v as HistoryScope)}>
            <SelectTrigger size="sm" className="h-7 max-w-40 shrink-0" aria-label="Which projects">
              <span className="truncate text-xs">
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent align="end">
              <SelectGroup>
                <SelectItem value="project">{projectName}</SelectItem>
                <SelectItem value="all">All projects</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        )}
        <Button variant="ghost" size="xs" className="h-7 shrink-0" disabled={!data?.visits.length} onClick={() => setConfirming(true)}>
          Clear all…
        </Button>
        <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Close history" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      {error && <p className="px-3 pt-2 text-xs text-destructive">{error}</p>}
      {data && !days.length ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{query ? 'Nothing found' : 'No history'}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto flex max-w-3xl flex-col gap-4 p-3">
            {days.map((day) => (
              <section key={day.start} className="group/day flex flex-col">
                <div className="flex h-7 items-center justify-between px-2">
                  <h3 className="text-xs font-medium text-muted-foreground">{dayLabel(day.start)}</h3>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="opacity-0 group-focus-within/day:opacity-100 group-hover/day:opacity-100"
                    onClick={() => remove({ from: day.start, to: day.end })}
                  >
                    Clear day
                  </Button>
                </div>
                {day.visits.map((visit) => (
                  <VisitRow
                    key={visit.id}
                    visit={visit}
                    icon={siteIcon(data?.favicons ?? {}, visit.url)}
                    elsewhere={scope === 'all' && visit.project !== project ? projectLabel(visit.project) : undefined}
                    onOpen={(newTab) => onOpen(visit.url, newTab)}
                    onRemove={() => remove({ ids: [visit.id] })}
                  />
                ))}
              </section>
            ))}
          </div>
        </ScrollArea>
      )}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent size="sm" container={container}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Clear {whose} in {where}?
            </AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirming(false)
                remove({ all: true })
              }}
            >
              Clear
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function VisitRow({
  visit,
  icon,
  elsewhere,
  onOpen,
  onRemove
}: {
  visit: HistoryVisit
  icon?: string
  elsewhere?: string
  onOpen: (newTab: boolean) => void
  onRemove: () => void
}) {
  return (
    <div className="group/row flex h-8 items-center gap-2 rounded-md px-2 text-xs focus-within:bg-muted/60 hover:bg-muted/60">
      <span className="w-16 shrink-0 whitespace-nowrap text-muted-foreground tabular-nums">{visitTime(visit.at)}</span>
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 text-left outline-none"
        onClick={(e) => onOpen(isMac ? e.metaKey : e.ctrlKey)}
        onAuxClick={(e) => e.button === 1 && onOpen(true)}
      >
        {icon ? <img src={icon} alt="" className="size-3.5 shrink-0 rounded-sm" /> : <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className="min-w-0 shrink truncate">{visit.title || displayUrl(visit.url)}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{displayUrl(visit.url)}</span>
      </button>
      {visit.agent && <span aria-label="Opened by the agent" className="size-1.5 shrink-0 rounded-full bg-agent" />}
      {elsewhere && <span className="max-w-32 shrink-0 truncate text-muted-foreground">{elsewhere}</span>}
      <button
        type="button"
        aria-label="Remove from history"
        className={cn(
          'flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none group-hover/row:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100'
        )}
        onClick={onRemove}
      >
        <XIcon className="size-3" />
      </button>
    </div>
  )
}
