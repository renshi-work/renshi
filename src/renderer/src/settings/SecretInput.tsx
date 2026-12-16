import { useState, type ReactNode } from 'react'
import { KeyRoundIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Input } from '@renshi/design/components/input'
import { cn } from '@/lib/utils'

/**
 * A token field that never shows the saved value: it goes to the OS keychain on Save, and
 * afterwards the field only says one is saved and offers to replace it.
 */
export function SecretInput({
  saved,
  placeholder,
  label,
  className,
  onSave,
  onRemove,
  extra
}: {
  saved: boolean
  placeholder: string
  label: string
  /** Of the field (default: a fixed width). */
  className?: string
  onSave: (secret: string) => Promise<void>
  /** Offers to forget the saved secret. */
  onRemove?: () => Promise<void>
  /** After Save, while the field shows (another way to set it). */
  extra?: ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    if (!draft.trim()) return
    setBusy(true)
    try {
      await onSave(draft.trim())
      setDraft('')
      setEditing(false)
    } finally {
      setBusy(false)
    }
  }

  if (saved && !editing) {
    return (
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <KeyRoundIcon className="size-3.5" />
          Saved in the keychain
        </span>
        <Button variant="outline" size="xs" onClick={() => setEditing(true)}>
          Replace
        </Button>
        {onRemove && (
          <Button variant="ghost" size="xs" onClick={() => void onRemove()}>
            Remove
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className="flex items-center gap-2">
      <Input
        type="password"
        aria-label={label}
        autoFocus={editing}
        variant="mono"
        className={cn('w-56', className)}
        placeholder={placeholder}
        spellCheck={false}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save()
          if (e.key === 'Escape' && saved) {
            // Only leave the field, not the settings screen.
            e.preventDefault()
            setEditing(false)
          }
        }}
      />
      <Button size="sm" disabled={!draft.trim() || busy} onClick={() => void save()}>
        Save
      </Button>
      {extra}
    </div>
  )
}
