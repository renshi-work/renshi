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

/** Bottom-left (a toast's width, not the sidebar's), once Renshi has been used a while and the user has been idle: asks for a star on GitHub, once. */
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
      className="fixed bottom-3 left-3 z-50 flex w-sm animate-in flex-col gap-1 rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg duration-300 fade-in slide-in-from-bottom-2"
    >
      <div className="flex items-center gap-2">
        <StarIcon className="size-5 shrink-0 text-warning" />
        <div className="min-w-0 flex-1 truncate font-medium">Enjoying Renshi?</div>
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={dismiss}>
          <XIcon />
        </Button>
      </div>
      <div className="text-sm text-muted-foreground">Give us a star on GitHub to let us know!</div>
      <div className="mt-2 flex justify-end gap-2">
        <Button variant="secondary" onClick={dismiss}>
          Dismiss
        </Button>
        <Button onClick={star}>Star on GitHub</Button>
      </div>
    </div>
  )
}
