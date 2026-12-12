import { StarIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { useStore } from '@/lib/store'
import { trackUi } from '@/lib/telemetry'
import { useUpdateState } from '../../updates/renderer'
import { dismissStarPrompt, REPO_URL, starPromptStore } from './star-prompt'
import { useIdle } from './use-idle'

const IDLE_MS = 30_000

/** Bottom-left, once Renshi has been used a while and the user has been idle: asks for a star on GitHub, once. */
export function StarPrompt() {
  const ask = useStore(starPromptStore, (wanted) => wanted)
  const idle = useIdle(IDLE_MS, ask)
  const updateReady = useUpdateState()?.status === 'ready'
  if (!ask || !idle || updateReady) return null

  const dismiss = () => {
    trackUi({ event: 'star_prompt', action: 'dismiss' })
    dismissStarPrompt()
  }
  const star = () => {
    report(systemClient.openExternal(REPO_URL), 'Could not open the link')
    trackUi({ event: 'star_prompt', action: 'star' })
    dismissStarPrompt()
  }

  return (
    <div
      role="status"
      className="fixed bottom-3 left-3 z-50 flex w-60 animate-in flex-col gap-2 rounded-xl border bg-popover py-2.5 pr-2 pl-3 text-popover-foreground shadow-lg duration-300 fade-in slide-in-from-bottom-2"
    >
      <div className="flex items-center gap-2">
        <StarIcon className="size-4 shrink-0 text-warning" />
        <div className="min-w-0 flex-1 truncate text-sm font-medium">Enjoying Renshi?</div>
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={dismiss}>
          <XIcon />
        </Button>
      </div>
      <div className="pr-1 text-xs text-muted-foreground">Give us a star on GitHub to let us know!</div>
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="sm" onClick={dismiss}>
          Dismiss
        </Button>
        <Button size="sm" onClick={star}>
          Star on GitHub
        </Button>
      </div>
    </div>
  )
}
