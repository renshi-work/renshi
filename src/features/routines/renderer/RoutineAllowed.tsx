import { ShieldCheckIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@renshi/design/components/popover'
import type { RoutineState } from '../shared'
import { disallow } from './actions'
import { allowanceWords, allowedCount } from './allowance-words'

/** What "Allow for this routine" let its runs do: how many, and a list where each can be taken back. */
export function RoutineAllowed({ routine }: { routine: RoutineState }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm">
          <ShieldCheckIcon data-icon="inline-start" />
          {allowedCount(routine.allowed)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-80 w-85 gap-1 overflow-y-auto p-3" aria-label="Allowed without asking">
        <PopoverTitle className="text-2sm">Allowed without asking</PopoverTitle>
        <ul>
          {routine.allowed.map((allowance) => {
            const { text, code, detail } = allowanceWords(allowance)
            return (
              <li key={`${allowance.tool}\n${allowance.what ?? ''}`} className="flex min-h-8 items-center gap-2">
                <span className="min-w-0 flex-1" title={detail}>
                  {code ? <code className="line-clamp-3 font-mono text-xs break-all">{text}</code> : <span className="line-clamp-3 text-2sm wrap-break-word">{text}</span>}
                </span>
                <Button variant="ghost" size="icon-xs" aria-label={`Ask again for ${text}`} onClick={() => disallow(routine.id, allowance)}>
                  <XIcon />
                </Button>
              </li>
            )
          })}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
