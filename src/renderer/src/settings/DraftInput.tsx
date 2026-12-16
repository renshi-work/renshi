import { useState } from 'react'
import { Input } from '@renshi/design/components/input'
import { cn } from '@/lib/utils'

/** A text setting saved (trimmed) when it loses focus or on Enter. Give it `key={value}` to take outside changes. */
export function DraftInput({
  value,
  placeholder,
  mono = true,
  className,
  type,
  autoComplete,
  'aria-label': ariaLabel,
  onCommit
}: {
  value: string
  placeholder: string
  mono?: boolean
  className?: string
  /** The input's `type` (`email`…); text by default. */
  type?: string
  autoComplete?: string
  'aria-label'?: string
  onCommit: (v: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const commit = () => draft.trim() !== value && onCommit(draft.trim())
  return (
    <Input
      type={type}
      autoComplete={autoComplete}
      aria-label={ariaLabel}
      variant={mono ? 'mono' : 'default'}
      className={cn('w-64', className)}
      spellCheck={false}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}
