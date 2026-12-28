import { useEffect, useState } from 'react'
import { CheckIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { AppLogo } from '@/components/AppLogo'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { useStore } from '@/lib/store'
import { trackUi } from '@/lib/telemetry'
import { cn } from '@/lib/utils'
import { useUpdateState } from '../../updates/renderer'
import { GitHubMark } from './GitHubMark'
import night from './night.webp'
import { answerStarPrompt, dismissStarPrompt, REPO_URL, starPromptStore } from './star-prompt'
import { useIdle } from './use-idle'

const IDLE_MS = 30_000
/** How long "Thank you" shows, once the user is back in the window, before the toast leaves. */
const THANKS_MS = 900

/**
 * Bottom-left, once Renshi has been used a while and the user has been idle: the brand charter's night picture with the
 * logo on its sky, one sentence, Star on GitHub and No thanks. Asks once.
 */
export function StarPrompt() {
  const ask = useStore(starPromptStore, (wanted) => wanted)
  const idle = useIdle(IDLE_MS, ask)
  const updateReady = useUpdateState()?.status === 'ready'
  const [answer, setAnswer] = useState<'star' | 'dismiss' | null>(null)
  const [leaving, setLeaving] = useState(false)

  // GitHub takes the focus: the thanks waits for the user to come back, then the toast leaves.
  useEffect(() => {
    if (answer !== 'star' || leaving) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const start = () => {
      clearTimeout(timer)
      timer = setTimeout(() => setLeaving(true), THANKS_MS)
    }
    const pause = () => clearTimeout(timer)
    start()
    window.addEventListener('focus', start)
    window.addEventListener('blur', pause)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', start)
      window.removeEventListener('blur', pause)
    }
  }, [answer, leaving])

  if (!ask || !idle || updateReady) return null

  const dismiss = () => {
    if (answer) return
    trackUi({ event: 'star_prompt', action: 'dismiss' })
    answerStarPrompt()
    setAnswer('dismiss')
    setLeaving(true)
  }
  const star = () => {
    if (answer) return
    report(systemClient.openExternal(REPO_URL), 'Could not open the link')
    trackUi({ event: 'star_prompt', action: 'star' })
    answerStarPrompt()
    setAnswer('star')
  }

  return (
    <div
      role="status"
      className={cn(
        'fixed bottom-3 left-3 z-50 w-80 overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-toast ease-toast',
        leaving
          ? 'animate-out duration-200 fill-mode-forwards fade-out motion-safe:zoom-out-95'
          : 'animate-in duration-500 fade-in motion-safe:zoom-in-95 motion-safe:slide-in-from-bottom-2'
      )}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) dismissStarPrompt()
      }}
    >
      <div className="relative h-28">
        <img src={night} alt="" className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0 bg-linear-to-b from-transparent from-55% to-popover" />
        <AppLogo className="absolute top-4 left-4 h-5 w-auto text-picture-foreground" />
      </div>
      <div className="px-4 pt-1 pb-4">
        <p className="text-2sm text-balance">If it has earned a place in your day, a star on GitHub helps others find it.</p>
        <div className="mt-3 flex items-center gap-1.5">
          <Button onClick={star}>
            {answer === 'star' ? <CheckIcon data-icon="inline-start" /> : <GitHubMark data-icon="inline-start" />}
            {answer === 'star' ? 'Thank you' : 'Star on GitHub'}
          </Button>
          <Button variant="quiet" onClick={dismiss}>
            No thanks
          </Button>
        </div>
      </div>
    </div>
  )
}
