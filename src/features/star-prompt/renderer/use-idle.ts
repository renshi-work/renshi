import { useEffect, useState } from 'react'

const INPUT = ['pointerdown', 'keydown', 'wheel'] as const

/**
 * True once `ms` have passed with no pointer, key or wheel input while the window has focus. Input restarts the wait,
 * losing focus pauses it (it starts over on focus). Stays true once reached.
 */
export function useIdle(ms: number, enabled: boolean): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    if (!enabled || idle) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const restart = () => {
      clearTimeout(timer)
      timer = document.hasFocus() ? setTimeout(() => setIdle(true), ms) : undefined
    }
    const pause = () => clearTimeout(timer)
    restart()
    for (const type of INPUT) window.addEventListener(type, restart, { passive: true, capture: true })
    window.addEventListener('focus', restart)
    window.addEventListener('blur', pause)
    return () => {
      clearTimeout(timer)
      for (const type of INPUT) window.removeEventListener(type, restart, { capture: true })
      window.removeEventListener('focus', restart)
      window.removeEventListener('blur', pause)
    }
  }, [ms, enabled, idle])
  return idle
}
