import { useMemo, useRef, useState, type PointerEvent } from 'react'
import type { AgentArtifact } from '../../../features/agent-artifacts/shared'
import { useFeedbackAvailable } from '../../../features/feedback/renderer'
import { findHost } from '../../../features/find/renderer'
import { useOpenInApps } from '../../../features/open-in/renderer'
import { DRAFT_TEST_CASES_SKILL, canDraftTestCases, skillCommand } from '../../../features/skills/renderer'
import { activeChat } from '../../../shared/chats'
import type { Project } from '../../../shared/core/projects'
import type { SessionMeta } from '../../../shared/core/sessions'
import { chatProfile, draftsTestCases } from '../../../shared/profiles'
import { Command, CommandDialog, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from '@renshi/design/components/command'
import type { PaletteCommand } from '@/commands/dispatch'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useSettings } from '@/hooks/use-settings'
import { projectName } from '@/lib/sessions'
import { shortcutLabel, spokenShortcut } from '@/lib/shortcuts'
import { useOpenBrowsers } from '@/store/sessions/hooks'
import { useListLayout, useListLayoutToggleable } from '@/workspace/list-tab'
import { useOfferedViews } from '@/workspace/offered-views'
import { pillTarget, readPills } from '@/workspace/pills'
import { DYNAMIC_WORKSPACE_TABS } from '@/workspace/tabs'
import { focusLabel, type PaletteFocus } from './focus'
import { rankRows } from './rank'
import { readRecent, recordPick } from './recent'
import { messageRows, openRows, openingGroups, paletteRows, type PaletteRow, type RowGroup } from './rows'

const PLACEHOLDER = 'Search or run a command…'

interface PaletteProps {
  sessions: SessionMeta[]
  /** The project chosen in the sidebar's chip, which ⌘1…⌘9 follow (null: All projects). */
  project: string | null
  /** Most recently used first. */
  projects: Project[]
  /** The session on screen, if any. */
  active: SessionMeta | null
  /** Where the keyboard was when the palette opened. */
  focus: PaletteFocus
  /** The active session's agent artifacts. */
  artifacts: AgentArtifact[]
  onCommand: (command: PaletteCommand) => void
}

/** What the commands act on: the project, the session, then its chat or what its workspace shows. */
interface PaletteContext {
  project: string
  parts: [project: string, title: string, focus: string]
}

function usePaletteContext({ projects, active, focus }: PaletteProps, views: ReturnType<typeof useAppViews>): PaletteContext | null {
  const browsers = useOpenBrowsers()
  if (!active) return null
  const name = projects.find((p) => p.path === active.project)?.name ?? projectName(active.project)
  const url = focus.area === 'browser' ? browsers?.[focus.id]?.url : undefined
  const view = focus.area === 'workspace' ? views.find((v) => v.value === focus.view)?.name : undefined
  return { project: active.project, parts: [name, active.title, focusLabel(focus, { chat: `Chat ${activeChat(active).slot}`, url, view })] }
}

/** The apps' views placed in the session on screen. */
function useAppViews(active: SessionMeta | null) {
  const settings = useSettings()
  const id = active?.id
  const project = active?.project
  return useMemo(() => (id && project ? DYNAMIC_WORKSPACE_TABS.flatMap((kind) => kind.tabs({ id, project, settings })) : []), [id, project, settings])
}

/** ⌘K: one field, one list. It opens on what comes next; typing ranks everything it knows, the best first. */
export function CommandPalette({ open, onOpenChange, ...props }: PaletteProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const views = useAppViews(props.active)
  const context = usePaletteContext(props, views)
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command palette"
      description={context?.parts.join(' › ') ?? PLACEHOLDER}
      className="top-16 flex max-h-4/5 flex-col gap-0 sm:max-w-2xl motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"
      // What the command put the caret in (the message box, a terminal) keeps it.
      onCloseAutoFocus={(e) => {
        const now = document.activeElement
        if (now && now !== document.body && !now.closest('[data-slot="dialog-content"]')) e.preventDefault()
      }}
    >
      <PaletteBody
        {...props}
        views={views}
        context={context}
        onRun={(row) => {
          onOpenChange(false)
          props.onCommand(row.command)
        }}
      />
    </CommandDialog>
  )
}

/** Mounted while the palette is open: each opening starts empty. */
function PaletteBody({
  sessions,
  project,
  projects,
  active,
  focus,
  artifacts,
  views,
  context,
  onRun
}: PaletteProps & { views: ReturnType<typeof useAppViews>; context: PaletteContext | null; onRun: (row: PaletteRow) => void }) {
  const settings = useSettings()
  const feedback = useFeedbackAvailable()
  const openInApps = useOpenInApps()
  const listLayout = useListLayout()
  const layout = useListLayoutToggleable()
  const offered = useOfferedViews()
  const [query, setQuery] = useState('')
  const [recent] = useState(readRecent)
  // What was on screen as it opened.
  const [find] = useState(() => !!findHost())
  const [browserShown] = useState(() => {
    const pills = active && readPills(active.id)
    return !!pills?.shown && !pills.hidden && pillTarget(pills.shown).kind === 'browser'
  })
  const sources = useMemo(() => {
    const chat = active && activeChat(active)
    const canDraft = !!active && !!chat && canDraftTestCases(settings, active.project) && draftsTestCases(chatProfile(settings, chat))
    const tabs = offered?.sessionId === active?.id ? offered : null
    return {
      settings,
      sessions,
      chip: project,
      projects,
      active,
      artifacts: active ? artifacts : [],
      openInApps,
      absent: tabs?.absent ?? [],
      unoffered: tabs?.unoffered ?? [],
      views,
      listLayout,
      draft: canDraft ? skillCommand(chat.provider, DRAFT_TEST_CASES_SKILL) : undefined,
      browserShown,
      find,
      layout,
      feedback
    }
  }, [settings, sessions, project, projects, active, artifacts, openInApps, offered, views, listLayout, browserShown, find, layout, feedback])
  const rows = useMemo(() => paletteRows(sources), [sources])

  const text = query.trim()
  const groups = useMemo((): RowGroup[] => {
    if (!text) return openingGroups(rows, { open: openRows(sources), recent, focus, active })
    const found = rankRows(rows, text, { recent, here: active ? focus.area : null })
    if (found.length) return [{ id: 'found', heading: '', rows: found, mixed: true }]
    const target = projects.find((p) => p.path === (active?.project ?? project)) ?? projects[0]
    return [{ id: 'text', heading: `Use “${text}”`, rows: messageRows(text, active, target) }]
  }, [text, rows, sources, recent, focus, active, projects, project])

  // The pointer selects the row under it only once it has moved: a list changing under a still one keeps its selection.
  const pointer = useRef<string | null>(null)
  const onPointerMove = (e: PointerEvent) => {
    const at = `${e.screenX},${e.screenY}`
    if (pointer.current === null || pointer.current === at) e.stopPropagation()
    pointer.current = at
  }

  const run = (row: PaletteRow, group: RowGroup) => {
    // A message is not a command to repeat.
    if (group.id !== 'text') recordPick(row.id)
    onRun(row)
  }

  return (
    <Command shouldFilter={false} loop label="Command palette" className="h-auto min-h-0">
      {context && (
        <div aria-hidden className="flex min-w-0 shrink-0 items-center gap-1.5 px-3 pt-2 pb-1 text-xs text-muted-foreground">
          <ProjectAvatar path={context.project} />
          <span className="max-w-1/3 shrink-0 truncate">{context.parts[0]}</span>
          <span>›</span>
          <span className="min-w-0 truncate">{context.parts[1]}</span>
          <span>›</span>
          <span className="max-w-1/3 shrink-0 truncate">{context.parts[2]}</span>
        </div>
      )}
      <CommandInput placeholder={PLACEHOLDER} value={query} onValueChange={setQuery} />
      <CommandList
        onPointerMoveCapture={onPointerMove}
        className="h-(--cmdk-list-height) max-h-144 min-h-0 transition-[height] duration-120 ease-out motion-reduce:transition-none"
      >
        {groups.map((group) => (
          <CommandGroup key={group.id} heading={group.heading || undefined}>
            {group.rows.map((row) => (
              <CommandItem key={row.id} value={`${group.id} ${row.id}`} onSelect={() => run(row, group)}>
                <PaletteRowContent row={row} detail={group.mixed || row.named} />
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  )
}

/** Its name, which gives way first when it is long, its grey words, then its key, never cut. */
function PaletteRowContent({ row, detail }: { row: PaletteRow; detail?: boolean }) {
  return (
    <>
      {row.icon}
      <span className="min-w-0 truncate">{row.label}</span>
      {detail && row.detail && (
        <span className="flex max-w-2/5 shrink-0 items-center gap-1.5 text-muted-foreground">
          {row.project && <ProjectAvatar path={row.project} />}
          <span className="truncate">{row.detail}</span>
        </span>
      )}
      {row.keys && (
        <CommandShortcut className="shrink-0 pl-2">
          <span aria-hidden>{shortcutLabel(row.keys)}</span>
          <span className="sr-only">{spokenShortcut(row.keys)}</span>
        </CommandShortcut>
      )}
    </>
  )
}
