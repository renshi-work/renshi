import { useState } from 'react'
import { Textarea } from '@renshi/design/components/textarea'

/** A longer text setting saved when it loses focus (not trimmed). Give it `key={value}` to take outside changes. */
export function DraftTextarea({
  value,
  placeholder,
  mono,
  rows = 6,
  'aria-label': ariaLabel,
  onCommit
}: {
  value: string
  placeholder: string
  mono?: boolean
  rows?: number
  'aria-label'?: string
  onCommit: (v: string) => void
}) {
  const [draft, setDraft] = useState(value)
  return (
    <Textarea
      rows={rows}
      aria-label={ariaLabel}
      spellCheck={!mono}
      className={mono ? 'font-mono text-xs' : undefined}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
    />
  )
}
