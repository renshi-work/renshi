import { useEffect, useState } from 'react'
import { AppLogo } from '@/components/AppLogo'
import { cn } from '@/lib/utils'

/**
 * Covers the window while the app boots (settings, projects and sessions load): the logo plays its intro (`AppLogo`:
 * the mark's bars grow in turn, then the name comes in), then the whole thing fades into the UI. The intro waits for
 * the window to paint frames (it is shown on ready-to-show), so no part of it plays unseen. `onIntroEnd` fires once it
 * has played; `leaving` starts the fade; `onGone` fires when that is over so the parent can unmount it.
 */
export function Splash({ leaving, onIntroEnd, onGone }: { leaving: boolean; onIntroEnd: () => void; onGone: () => void }) {
  const [play, setPlay] = useState(false)
  useEffect(() => {
    // Two frames: the first one the window actually paints, then start.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setPlay(true))
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  return (
    <div
      aria-hidden
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-background text-foreground select-none',
        leaving && 'pointer-events-none animate-splash-out'
      )}
      onAnimationEnd={(e) => {
        if (leaving && e.target === e.currentTarget) onGone()
      }}
    >
      <AppLogo play={play} onPlayed={onIntroEnd} className={cn('h-10 w-auto', !play && 'invisible')} />
    </div>
  )
}
