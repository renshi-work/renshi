import { PlayIcon, PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'
import { TerminalView } from './TerminalView'
import type { SessionTerminals } from './use-session-terminals'
import type { TerminalInfo } from '../shared'
import { shortcutLabel } from '@/lib/shortcuts'
import { SHORTCUTS } from '../../../shared/core/shortcuts'

/**
 * The Terminal pill's content: the session's shells (`useSessionTerminals`), a row of one tab per shell (a dot while
 * something runs in it), + and Run (the project's run command in a new shell; Stop while it runs), the shell picked
 * under it.
 */
export function TerminalPanel({
  terminals,
  onCreate,
  onShow,
  runScript,
  focusKey
}: {
  terminals: SessionTerminals
  /** Starts a shell (Run's with its command) and shows it. */
  onCreate: (command?: string) => void
  /** A shell's tab pressed: its terminal takes the focus. */
  onShow: () => void
  /** The project's run command, e.g. "pnpm dev". */
  runScript?: string
  /** Changes when the panel should focus its terminal. */
  focusKey: number
}) {
  const { list, activeId, setActiveId } = terminals
  // Asked first while something runs in it (`CloseTerminalDialog`).
  const close = (t: TerminalInfo) => terminals.requestClose([t.id], `Close ${t.title}?`)

  const running = runScript ? list.find((t) => t.command === runScript && t.exited === undefined) : undefined

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b px-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {list.map((t) => (
            <div
              key={t.id}
              className={cn(
                'group/term flex h-6 shrink-0 items-center gap-1 rounded-md pr-0.5 pl-2 text-xs',
                t.id === activeId ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveId(t.id)
                  onShow()
                }}
                className={cn('flex min-w-0 items-center gap-1.5', t.exited !== undefined && 'line-through opacity-60')}
                title={t.command ?? t.title}
                aria-label={t.running ? `${t.title}, ${t.running} running` : undefined}
              >
                {t.running && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />}
                <span className="max-w-40 truncate">{t.title}</span>
              </button>
              <button
                type="button"
                onClick={() => close(t)}
                className="rounded-sm p-0.5 opacity-0 group-hover/term:opacity-100 hover:bg-accent"
                aria-label={`Close ${t.title}`}
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ))}
          <Button variant="ghost" size="icon-xs" onClick={() => onCreate()} title="New terminal">
            <PlusIcon />
          </Button>
        </div>
        {running ? (
          <Button variant="outline" size="xs" onClick={() => report(terminals.close(running.id), 'Could not stop the run command')} title={`Stop ${runScript}`}>
            <span className="size-1.5 rounded-full bg-success" />
            Stop
          </Button>
        ) : (
          <Button
            variant="outline"
            size="xs"
            disabled={!runScript}
            onClick={() => runScript && onCreate(runScript)}
            title={runScript ? `Run ${runScript}` : 'Set a run command in the project settings'}
          >
            <PlayIcon data-icon="inline-start" />
            Run
            <Kbd>{shortcutLabel(SHORTCUTS.run.keys)}</Kbd>
          </Button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {list.map((t) => (
          <TerminalView key={t.id} terminalId={t.id} active={t.id === activeId} focusKey={focusKey} />
        ))}
      </div>
    </div>
  )
}
