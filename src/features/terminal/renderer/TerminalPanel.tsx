import { PlayIcon, PlusIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { SubTab } from '@/components/SubTab'
import { SubTabRow } from '@/components/SubTabRow'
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
      <SubTabRow
        tabs={list.map((t) => (
          <SubTab key={t.id} active={t.id === activeId} className="shrink-0" closeLabel={`Close ${t.title}`} onClose={() => close(t)}>
            <button
              type="button"
              onClick={() => {
                setActiveId(t.id)
                onShow()
              }}
              // Only the shown shell's × can be reached with the keyboard.
              onKeyDown={(e) => {
                if (e.key !== 'Delete') return
                e.preventDefault()
                close(t)
              }}
              className={cn(
                '-ml-2 flex h-full min-w-0 items-center gap-1.5 rounded-md pl-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                t.exited !== undefined && 'line-through opacity-60'
              )}
              title={t.command ?? t.title}
              aria-label={t.running ? `${t.title}, ${t.running} running` : undefined}
            >
              <span className="max-w-40 truncate">{t.title}</span>
            </button>
          </SubTab>
        ))}
      >
        <Button variant="ghost" size="icon-xs" className="shrink-0" onClick={() => onCreate()} title="New terminal">
          <PlusIcon />
        </Button>
        {running ? (
          <Button variant="outline" size="xs" className="ml-auto" onClick={() => report(terminals.close(running.id), 'Could not stop the run command')} title={`Stop ${runScript}`}>
            <span className="size-1.5 rounded-full bg-success" />
            Stop
          </Button>
        ) : (
          <Button
            variant="outline"
            size="xs"
            className="ml-auto"
            disabled={!runScript}
            onClick={() => runScript && onCreate(runScript)}
            title={runScript ? `Run ${runScript}` : 'Set a run command in the project settings'}
          >
            <PlayIcon data-icon="inline-start" />
            Run
            <Kbd>{shortcutLabel(SHORTCUTS.run.keys)}</Kbd>
          </Button>
        )}
      </SubTabRow>
      <div className="flex min-h-0 flex-1 flex-col">
        {list.map((t) => (
          <TerminalView key={t.id} terminalId={t.id} active={t.id === activeId} focusKey={focusKey} />
        ))}
      </div>
    </div>
  )
}
