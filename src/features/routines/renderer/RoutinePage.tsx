import { ChevronLeftIcon, MoreHorizontalIcon, PlayIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Label } from '@renshi/design/components/label'
import { Switch } from '@renshi/design/components/switch'
import { RenameField } from '@/components/RenameField'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { useNow } from '@/hooks/use-now'
import { cn } from '@/lib/utils'
import type { SettingsPageId } from '@/settings/page-ids'
import { LONGEST_NAME, runActive, type RoutineMissed, type RoutineRun, type RoutineState, type RoutineTell } from '../shared'
import { changeRoutine, pauseRoutine, runRoutine } from './actions'
import { HintSelect, type HintOptions } from './HintSelect'
import { endRename, renameRoutine } from './place'
import { RoutineAllowed } from './RoutineAllowed'
import { RoutineBanner } from './RoutineBanner'
import { RoutineMenuItems } from './RoutineMenuItems'
import { RoutineMessage } from './RoutineMessage'
import { RoutinePlace } from './RoutinePlace'
import { RoutineRuns } from './RoutineRuns'
import { RoutineSettingRow } from './RoutineSettingRow'
import { RoutineWhen } from './RoutineWhen'
import { headLine, isOver, pageBanner } from './status'

const TELL: HintOptions<RoutineTell> = {
  always: { label: 'After every run', hint: 'A banner, and the session waits in the sidebar.' },
  finds: { label: 'When it finds something', hint: 'The agent decides. If there is nothing to read, the session goes to Settled.' },
  stuck: { label: 'Only when it is stuck', hint: 'An approval, a question or an error.' }
}

const MISSED: HintOptions<RoutineMissed> = {
  run: { label: 'Run once when Renshi opens', hint: 'One run, however many were missed.' },
  skip: { label: 'Skip it', hint: 'It waits for the next time.' }
}

/** One routine: when it runs next, what it sends and with what, its settings and its runs. Every control saves at once, the message on Save. */
export function RoutinePage({
  routine,
  runs,
  unread,
  sessions,
  renaming,
  onBack,
  onDelete,
  onSettings
}: {
  routine: RoutineState
  /** The routine's, newest first. */
  runs: RoutineRun[]
  unread: ReadonlySet<string>
  /** The sessions that are still there. */
  sessions: ReadonlySet<string>
  renaming: boolean
  /** In a narrow window, where it covers the list. */
  onBack?: () => void
  onDelete: () => void
  onSettings: (page: SettingsPageId, target?: string) => void
}) {
  const now = useNow()
  const head = headLine(routine, runs, now)
  const banner = pageBanner(runs)
  const over = isOver(routine)
  return (
    <section aria-label={routine.name} className="flex min-w-0 flex-1 flex-col">
      <header className={cn('flex h-11 shrink-0 items-center gap-2 border-b pr-3 app-drag', onBack ? 'pl-2' : 'pl-8')}>
        {onBack && (
          <>
            <SidebarToggle />
            <Button variant="ghost" size="icon-sm" className="app-no-drag" aria-label="Back to the routines" onClick={onBack}>
              <ChevronLeftIcon />
            </Button>
          </>
        )}
        <div className="flex min-w-0 flex-1">
          {renaming ? (
            <RenameField
              value={routine.name}
              label="Routine name"
              maxLength={LONGEST_NAME}
              className="w-80 font-semibold app-no-drag"
              onDone={(name) => {
                endRename()
                if (name) changeRoutine(routine.id, { name })
              }}
            />
          ) : (
            <h2 className="truncate text-sm font-semibold app-no-drag" title={routine.name} onDoubleClick={() => renameRoutine(routine.id)}>
              {routine.name}
            </h2>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 app-no-drag">
          <Button variant="outline" size="sm" disabled={runs.some(runActive)} onClick={() => runRoutine(routine.id)}>
            <PlayIcon data-icon="inline-start" />
            Run now
          </Button>
          {!over && (
            <Label className="ml-1">
              <span className={cn('text-2sm leading-none font-normal', routine.paused && 'text-muted-foreground')}>{routine.paused ? 'Paused' : 'On'}</span>
              <Switch aria-label="Run on schedule" checked={!routine.paused} onCheckedChange={() => pauseRoutine(routine)} />
            </Label>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="More">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <RoutineMenuItems routine={routine} runs={runs} menu="dropdown" onDelete={onDelete} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <TitleBarSpacer />
      </header>
      <div className={cn('min-h-0 flex-1 overflow-y-auto pt-6 pb-10', onBack ? 'px-4' : 'px-8')}>
        <div className="mx-auto flex w-full max-w-185 flex-col">
          <p className={cn('mb-3.5 text-lg/6 font-semibold tracking-tight', head.muted && 'text-muted-foreground')}>{head.text}</p>
          {banner && <RoutineBanner {...banner} now={now} hasSession={!!banner.run.sessionId && sessions.has(banner.run.sessionId)} />}
          <RoutineMessage routine={routine} onSettings={onSettings} />
          <RoutinePlace routine={routine} onSettings={onSettings} />
          <div className="mt-2.5 flex flex-col">
            <RoutineSettingRow label="When">
              <RoutineWhen schedule={routine.schedule} onChange={(schedule) => changeRoutine(routine.id, { schedule })} />
            </RoutineSettingRow>
            <RoutineSettingRow label="Tell me">
              <HintSelect label="Tell me" value={routine.tell} options={TELL} onChange={(tell) => changeRoutine(routine.id, { tell })} />
            </RoutineSettingRow>
            {!over && (
              <RoutineSettingRow label="If it was missed">
                <HintSelect label="If it was missed" value={routine.missed} options={MISSED} onChange={(missed) => changeRoutine(routine.id, { missed })} />
              </RoutineSettingRow>
            )}
            {routine.allowed.length > 0 && (
              <RoutineSettingRow label="Allowed without asking">
                <RoutineAllowed routine={routine} />
              </RoutineSettingRow>
            )}
          </div>
          <RoutineRuns runs={runs} unread={unread} sessions={sessions} />
        </div>
      </div>
    </section>
  )
}
