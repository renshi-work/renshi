import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

/**
 * A name as a text field, in place (a session's card, a routine's page): Enter or leaving it saves, Esc cancels. Only
 * the user leaves it (a click or a key elsewhere): a double-click's first click opens the session, whose composer takes
 * the caret a moment later, and a menu closing gives it back to its button; the field takes it again.
 */
export function RenameField({
  value: name,
  label,
  maxLength,
  className,
  onDone
}: {
  value: string
  label: string
  maxLength?: number
  className?: string
  /** The new name, or null when cancelled or unchanged. */
  onDone: (name: string | null) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  // Enter or Esc ends it, then the field unmounts and blurs: only the first one counts.
  const done = useRef(false)
  // A press or a key since the field opened: a blur after one is the user leaving.
  const userMoved = useRef(false)
  useEffect(() => {
    let frame = 0
    // The menu it was opened from holds the keyboard until it is gone: the field takes it as soon as it can.
    const take = () => {
      input.current?.focus()
      if (document.activeElement === input.current) input.current?.select()
      else if (!userMoved.current) frame = requestAnimationFrame(take)
    }
    take()
    const moved = () => (userMoved.current = true)
    window.addEventListener('pointerdown', moved, true)
    window.addEventListener('keydown', moved, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointerdown', moved, true)
      window.removeEventListener('keydown', moved, true)
    }
  }, [])
  const finish = (value: string | null) => {
    if (done.current) return
    done.current = true
    const next = value?.trim()
    onDone(next && next !== name ? next : null)
  }
  return (
    <input
      ref={input}
      defaultValue={name}
      aria-label={label}
      maxLength={maxLength}
      className={cn('-mx-1 min-w-0 rounded-sm bg-background px-1 text-sm text-foreground ring-2 ring-ring outline-hidden', className)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(e.currentTarget.value)
        } else if (e.key === 'Escape') {
          // Esc here cancels the rename only, not whatever is around it (the sidebar's clears its search).
          e.preventDefault()
          e.stopPropagation()
          finish(null)
        }
      }}
      onBlur={(e) => {
        if (userMoved.current || !document.hasFocus()) finish(e.currentTarget.value)
        else requestAnimationFrame(() => input.current?.focus())
      }}
    />
  )
}
