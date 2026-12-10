import { useRef, useState } from 'react'
import type { AppView } from '../../shared'
import { Input } from '@renshi/design/components/input'
import { saveSettings } from '@/hooks/use-settings'
import { stopRenaming } from './app-views'
import { cn } from '@/lib/utils'

/** A view's name typed in place (just added, or Rename): ↵ or leaving the field keeps it, Esc keeps the old one. */
export function ViewNameInput({ installation, view, className }: { installation: string; view: AppView; className?: string }) {
  const [name, setName] = useState(view.name)
  const finished = useRef(false)
  const done = (keep: boolean) => {
    if (finished.current) return
    finished.current = true
    stopRenaming()
    const next = name.trim()
    if (keep && next && next !== view.name) saveSettings({ type: 'app.view.save', installation, view: { ...view, name: next } })
  }
  return (
    <Input
      autoFocus
      aria-label="View name"
      value={name}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => done(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') done(true)
        else if (e.key === 'Escape') done(false)
      }}
      className={cn('h-7 w-40 px-2 text-sm', className)}
    />
  )
}
