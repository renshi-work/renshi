import { Fragment, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { AgentArtifact } from '../../../features/agent-artifacts/shared'
import { AppLogo, usePlaceCommands, type AppPlace } from '../../../features/apps/renderer'
import { useFeedbackAvailable } from '../../../features/feedback/renderer'
import { canSaveFile } from '../../../features/files/renderer'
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
import { placeName } from '@/lib/sessions'
import { cn } from '@/lib/utils'
import { shortcutLabel, spokenShortcut } from '@/lib/shortcuts'
import { readOpenSession, useOpenBrowsers } from '@/store/sessions/hooks'
import { siteViewOffer } from '../../../features/browsers/renderer'
import { useListToggle } from '@/workspace/list-tab'
import { useOfferedViews } from '@/workspace/offered-views'
import { pillTarget, readPills } from '@/workspace/pills'
import type { DynamicWorkspaceTab } from '@/workspace/tab-entry'
import { useDynamicWorkspaceTabs } from '@/workspace/tabs'
import { focusArea, focusLabel, type PaletteFocus } from './focus'
import { rankRows } from './rank'
import { readRecent, recordPick } from './recent'
import { groupFooter, messageRows, openRows, openingGroups, pageGroups, paletteRows, type PaletteRow, type RowGroup } from './rows'

const PLACEHOLDER = 'Search or run a command…'

interface PaletteProps {
  sessions: SessionMeta[]
  /** The project chosen in the sidebar's chip, which ⌘1…⌘9 follow (null: All projects). */
  project: string | null
  /** Most recently used first. */
  projects: Project[]
  /** The session on screen, if any. */
  active: SessionMeta | null
  /** The new session page on screen instead (`SessionMeta.draft`): its Open group only, no session's rows. */
  draft: SessionMeta | null
  /** Where the keyboard was when the palette opened. */
  focus: PaletteFocus
  /** The app's page on screen as it opened (its place in features/apps' command store), whose commands it lists. */
  page: string | null
  /** The active session's agent artifacts. */
  artifacts: AgentArtifact[]
  onCommand: (command: PaletteCommand) => void
}

/**
 * What the commands act on: the project, the session, then its chat or what its workspace shows (an app's page: its
 * title). Outside a session, an app's page on screen: the app, then its page.
 */
interface PaletteContext {
  /** The project's avatar first, or the app's logo. */
  project?: string
  app?: Pick<AppPlace, 'name' | 'icon'>
  parts: string[]
}

function usePaletteContext({ projects, active, draft, focus }: PaletteProps, views: DynamicWorkspaceTab[], page: AppPlace | undefined): PaletteContext | null {
  const browsers = useOpenBrowsers()
  // The new session page: its project › "New session", then the view in focus.
  if (draft) return { project: draft.project, parts: [placeName(draft.project, projects), draft.title, ...(page ? [page.title || page.name] : [])] }
  if (!active) return page ? { app: page, parts: [page.name, ...(page.title ? [page.title] : [])] } : null
  const name = placeName(active.project, projects)
  const url = focus.area === 'browser' ? browsers?.[focus.id]?.url : undefined
  const view = focus.area === 'workspace' ? views.find((v) => v.value === focus.view)?.name : undefined
  const pageName = page && (page.title || page.name)
  return { project: active.project, parts: [name, active.title, focusLabel(focus, { chat: `Chat ${activeChat(active).slot}`, url, view, page: pageName })] }
}

/** ⌘K: one field, one list. It opens on what comes next; typing ranks everything it knows, the best first. */
export function CommandPalette({ open, onOpenChange, ...props }: PaletteProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  // The apps' tabs of the session on screen: the context line names the one in focus, the list leaves out `unlisted` ones.
  const on = props.active ?? props.draft
  const views = useDynamicWorkspaceTabs(on?.id, on?.project)
  const page = usePlaceCommands(props.page)
  const context = usePaletteContext(props, views, page)
  const afterClose = useRef<PaletteCommand | null>(null)
  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command palette"
      description={context?.parts.join(' › ') ?? PLACEHOLDER}
      className="top-16 flex max-h-4/5 flex-col gap-0 sm:max-w-2xl motion-reduce:data-open:animate-none motion-reduce:data-closed:animate-none"
      // What the command put the caret in (the message box, a terminal) keeps it.
      onCloseAutoFocus={(e) => {
        const command = afterClose.current
        afterClose.current = null
        if (command) {
          e.preventDefault()
          props.onCommand(command)
          return
        }
        const now = document.activeElement
        if (now && now !== document.body && !now.closest('[data-slot="dialog-content"]')) e.preventDefault()
      }}
    >
      <PaletteBody
        {...props}
        views={views}
        context={context}
        place={page}
        onRun={(row) => {
          onOpenChange(false)
          // A page's command runs once the palette let the focus go: its frame takes the keyboard for it.
          if (row.command.type === 'app-command') afterClose.current = row.command
          else props.onCommand(row.command)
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
  draft,
  focus,
  artifacts,
  views,
  context,
  place,
  onRun
}: PaletteProps & { views: DynamicWorkspaceTab[]; context: PaletteContext | null; place: AppPlace | undefined; onRun: (row: PaletteRow) => void }) {
  const settings = useSettings()
  const feedback = useFeedbackAvailable()
  const openInApps = useOpenInApps()
  const listToggle = useListToggle()
  const offered = useOfferedViews()
  const [query, setQuery] = useState('')
  const [recent] = useState(readRecent)
  // What was on screen as it opened.
  const [find] = useState(() => !!findHost())
  const [save] = useState(canSaveFile)
  // The session's browser on screen, or the new session page's: their commands are the same.
  const [browsing] = useState(() => active ?? draft)
  const [browserShown] = useState(() => {
    const pills = browsing && readPills(browsing.id)
    return !!pills?.shown && !pills.hidden && pillTarget(pills.shown).kind === 'browser'
  })
  // The browser on screen is on an identity's web page the project has no view of: "Add page as a view".
  const [pageView] = useState(() => {
    const target = browserShown && browsing && readPills(browsing.id).shown
    const shown = target ? pillTarget(target) : null
    if (!browsing || shown?.kind !== 'browser') return false
    const browser = browsing.browsers?.find((b) => b.id === shown.id)
    const url = readOpenSession()?.browsers?.[shown.id]?.url ?? ''
    const identity = browser?.kind === 'identity' ? browser.identity : undefined
    return siteViewOffer({ identity, url, views: settings.projects[browsing.project]?.siteViews }).kind === 'add'
  })
  const sources = useMemo(() => {
    const chat = active && activeChat(active)
    const canDraft = !!active && !!chat && canDraftTestCases(settings, active.project) && draftsTestCases(chatProfile(settings, chat))
    const tabs = offered?.sessionId === (active ?? draft)?.id ? offered : null
    return {
      settings,
      sessions,
      chip: project,
      projects,
      active,
      newPage: draft,
      artifacts: active ? artifacts : [],
      openInApps,
      absent: tabs?.absent ?? [],
      unoffered: tabs?.unoffered ?? [],
      views,
      listToggle,
      draft: canDraft ? skillCommand(chat.provider, DRAFT_TEST_CASES_SKILL) : undefined,
      browserShown,
      pageView,
      find,
      save,
      feedback,
      page: place
    }
  }, [settings, sessions, project, projects, active, draft, artifacts, openInApps, offered, views, listToggle, browserShown, pageView, find, save, feedback, place])
  const rows = useMemo(() => paletteRows(sources), [sources])

  const text = query.trim()
  const groups = useMemo((): RowGroup[] => {
    if (!text) return openingGroups(rows, { open: openRows(sources), recent, focus, active, page: pageGroups(place) })
    const found = rankRows(rows, text, { recent, here: active || focus.area === 'app' ? focusArea(focus) : null })
    if (found.length) return [{ id: 'found', heading: '', rows: found, mixed: true, footer: groupFooter(found) }]
    return [{ id: 'text', heading: `Use “${text}”`, rows: messageRows(text, active, projects) }]
  }, [text, rows, sources, recent, focus, active, projects, place])

  // The pointer selects the row under it only once it has moved: a list changing under a still one keeps its selection.
  const pointer = useRef<string | null>(null)
  const onPointerMove = (e: PointerEvent) => {
    const at = `${e.screenX},${e.screenY}`
    if (pointer.current === null || pointer.current === at) e.stopPropagation()
    pointer.current = at
  }

  const footerId = useId()
  const run = (row: PaletteRow, group: RowGroup) => {
    // A message is not a command to repeat.
    if (group.id !== 'text') recordPick(row.id)
    onRun(row)
  }

  return (
    <Command shouldFilter={false} loop label="Command palette" className="h-auto min-h-0">
      {context && (
        <div aria-hidden className="flex min-w-0 shrink-0 items-center gap-1.5 px-3 pt-2 pb-1 text-xs text-muted-foreground">
          {context.project ? <ProjectAvatar path={context.project} /> : context.app && <AppLogo icon={context.app.icon} name={context.app.name} size="xs" />}
          {context.parts.map((part, i) => (
            <Fragment key={i}>
              {i > 0 && <span>›</span>}
              {/* The middle part gives way first; the last of two (an app's page title) too. */}
              <span className={cn('truncate', i === 0 || (i === 2 && context.parts.length === 3) ? 'max-w-1/3 shrink-0' : 'min-w-0')}>{part}</span>
            </Fragment>
          ))}
        </div>
      )}
      <CommandInput placeholder={PLACEHOLDER} value={query} onValueChange={setQuery} />
      <CommandList
        onPointerMoveCapture={onPointerMove}
        className="h-(--cmdk-list-height) max-h-144 min-h-0 transition-[height] duration-120 ease-out motion-reduce:transition-none"
      >
        {groups.map((group) => {
          const footer = group.footer?.map((line, i) => ({ line, id: `${footerId}-${group.id}-${i}` }))
          return (
            <CommandGroup key={group.id} heading={group.heading || undefined}>
              {group.rows.map((row) => {
                // Greyed, not cmdk's `disabled`, as the launcher and the + menu: the arrows still reach it, Enter does
                // nothing. cmdk sets `aria-disabled` itself (true would take it out of the arrows' reach): its words
                // say it is unavailable, its group's foot why.
                const greyed = !!row.unavailable || !!row.disabled
                return (
                  <CommandItem
                    key={row.id}
                    value={`${group.id} ${row.id}`}
                    unavailable={greyed}
                    aria-describedby={row.disabled ? footer?.map((f) => f.id).join(' ') : undefined}
                    onSelect={greyed ? undefined : () => run(row, group)}
                  >
                    <PaletteRowContent row={row} detail={group.mixed || row.named} />
                  </CommandItem>
                )
              })}
              {footer?.map(({ line, id }) => (
                <p key={line} id={id} className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">
                  {line}
                </p>
              ))}
            </CommandGroup>
          )
        })}
      </CommandList>
    </Command>
  )
}

/**
 * Its name, which gives way first when it is long, its grey words, then its key, never cut (or why it cannot run; a
 * new session page's greyed row, none: its group's foot says it).
 */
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
      {row.unavailable && <span className="ml-auto shrink-0 pl-2 text-xs text-muted-foreground">{row.unavailable}</span>}
      {row.disabled && <span className="sr-only">, unavailable</span>}
      {row.keys && !row.unavailable && !row.disabled && (
        <CommandShortcut className="shrink-0 pl-2">
          <span aria-hidden>{shortcutLabel(row.keys)}</span>
          <span className="sr-only">{spokenShortcut(row.keys)}</span>
        </CommandShortcut>
      )}
    </>
  )
}
