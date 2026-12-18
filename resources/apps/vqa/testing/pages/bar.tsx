import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { mcp, openEnvironments, openVariables } from '@renshi/app'
import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/ui'
import { CheckIcon, ChevronDownIcon, XIcon } from 'lucide-react'
import { batchPath } from '../paths'
import type { BatchRow, EnvironmentChoice, MissingVariables } from '../types'
import { batchSummary } from '../words'
import { server } from './api'
import { act, BatchBar } from './parts'

const ACTIVE: BatchRow['status'][] = ['waiting', 'starting', 'running']
/** Lines that end well leave after this long. */
const LEAVES_MS = 4000
/** Lines at most; the others are in Results. */
const MAX_LINES = 3

/** The environment batches started here run against. A picker from two environments on; none, no name. */
export function EnvironmentPicker({ choice, narrow }: { choice: EnvironmentChoice; narrow?: boolean }) {
  if (choice.list.length < 2) return null
  const picked = choice.list.find((e) => e.id === choice.picked) ?? choice.list.find((e) => e.session)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn('gap-1 font-normal text-muted-foreground', narrow && 'px-1.5')}>
          {picked?.name ?? 'Environment'}
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {choice.list.map((e) => (
          <DropdownMenuItem key={e.id} onSelect={() => act(() => server.pickEnvironment(e.id))}>
            <CheckIcon className={cn(e.id !== picked?.id && 'invisible')} />
            <span className="flex-1">{e.name}</span>
            {e.session && <span className="text-xs text-muted-foreground">This session</span>}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openEnvironments()}>Edit environments…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The one notice: variables the tests read that have no value on the environment picked. It never stops a run. */
export function VariablesNotice({ missing }: { missing?: MissingVariables }) {
  if (!missing?.names.length) return null
  const one = missing.names.length === 1
  const where = missing.environment ? ` for ${missing.environment}` : ''
  return (
    <div className="flex min-h-9 shrink-0 items-center gap-2 border-t bg-warning/10 px-3 text-xs">
      <span className="min-w-0 flex-1 truncate">
        {one ? (
          <>
            <code className="font-mono">{missing.names[0]}</code> has no value{where}
          </>
        ) : (
          `${missing.names.length} variables have no value${where}`
        )}
      </span>
      <Button variant="outline" size="xs" onClick={() => openVariables(missing.names, missing.environmentId)}>
        {one ? 'Add value' : 'Add values'}
      </Button>
    </div>
  )
}

/**
 * Each batch a line above the bar, while it runs and a little after: a click opens it. Passed and stopped ones leave by
 * themselves; a failure stays until it is opened or hidden. Run never blocks anything.
 */
export function RunningLines({ batches }: { batches: BatchRow[] }) {
  const navigate = useNavigate()
  const seen = useRef(new Set<string>())
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())

  for (const b of batches) if (ACTIVE.includes(b.status)) seen.current.add(b.id)
  const followed = batches.filter((b) => seen.current.has(b.id) && !hidden.has(b.id))
  const leaving = followed.filter((b) => b.status === 'passed' || b.status === 'stopped').map((b) => b.id)
  const key = leaving.join(' ')
  useEffect(() => {
    if (!key) return
    const timer = setTimeout(() => setHidden((h) => new Set([...h, ...key.split(' ')])), LEAVES_MS)
    return () => clearTimeout(timer)
  }, [key])

  if (!followed.length) return null
  const lines = followed.slice(0, MAX_LINES)
  const hide = (id: string) => setHidden((h) => new Set([...h, id]))
  return (
    <div className="flex shrink-0 flex-col gap-1 border-t px-3 py-2 text-xs">
      {lines.map((b) => {
        const active = ACTIVE.includes(b.status)
        const bad = b.status === 'failed' || b.status === 'not-started' || b.status === 'interrupted' || b.status === 'timed-out'
        return (
          <div key={b.id} className="flex flex-col gap-0.5">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                hide(b.id)
                navigate(batchPath(b.number))
              }}
              onKeyDown={(e) => e.key === 'Enter' && navigate(batchPath(b.number))}
              className={cn('group/line flex h-6 cursor-default items-center gap-3 rounded-md', bad && '-mx-1.5 bg-muted px-1.5')}
            >
              <span className="flex shrink-0 items-baseline gap-1.5">
                <span className="font-medium">Batch {b.number}</span>
                {b.environment && <span className="text-muted-foreground">{b.environment.name}</span>}
              </span>
              {b.status === 'waiting' ? <span className="flex-1 text-muted-foreground">{batchSummary(b)}</span> : <BatchBar counts={b.counts} status={b.status} className="min-w-8 flex-1" />}
              {b.status !== 'waiting' && <span className={cn('shrink-0 tabular-nums', bad ? 'text-destructive' : 'text-muted-foreground')}>{batchSummary(b)}</span>}
              {active ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="-my-1 shrink-0"
                  onClick={(e) => {
                    e.stopPropagation()
                    act(() => mcp.tests.stop_test_batch({ batch: b.number }), 'It could not be stopped')
                  }}
                >
                  {b.status === 'waiting' ? 'Cancel' : 'Stop'}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Hide"
                  className="-my-1 shrink-0 text-muted-foreground"
                  onClick={(e) => {
                    e.stopPropagation()
                    hide(b.id)
                  }}
                >
                  <XIcon />
                </Button>
              )}
            </div>
            {b.status === 'waiting' && <p className="text-muted-foreground">The tests start the app themselves, so batches take turns.</p>}
          </div>
        )
      })}
      {followed.length > MAX_LINES && (
        <button type="button" className="h-5 self-start text-muted-foreground hover:text-foreground" onClick={() => navigate('/results')}>
          {followed.length - MAX_LINES} more in Results
        </button>
      )}
    </div>
  )
}
