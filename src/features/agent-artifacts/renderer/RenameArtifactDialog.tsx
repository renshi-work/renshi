import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Input } from '@renshi/design/components/input'
import { errorMessage } from '@/lib/errors'

/** What the dialog renames: an artifact's display title, or a file or folder inside a folder artifact (on disk). */
export interface RenameRequest {
  /** Tells one request from the next, so the field starts again. */
  key: string
  title: string
  description?: ReactNode
  /** The field's accessible name. */
  label: string
  initial: string
  /** What is selected when it opens (the name before its extension); all of it when left out. */
  select?: [number, number]
  /**
   * Why the value cannot be taken, shown under the field; '' keeps Rename off with no message, null lets it go. Left
   * out: anything goes.
   */
  validate?: (value: string) => string | null
  /** Renames; a rejection stays in the dialog, under the field. */
  submit: (value: string) => Promise<unknown> | void
}

/** Renames what `request` says, inside the pane it concerns; closes once that worked. */
export function RenameArtifactDialog({ request, onClose }: { request: RenameRequest | null; onClose: () => void }) {
  return (
    <Dialog open={!!request} onOpenChange={(open) => !open && onClose()}>
      {request && <RenameForm key={request.key} request={request} onClose={onClose} />}
    </Dialog>
  )
}

function RenameForm({ request, onClose }: { request: RenameRequest; onClose: () => void }) {
  const [value, setValue] = useState(request.initial)
  const [failed, setFailed] = useState('')
  const [busy, setBusy] = useState(false)
  /** The user typed: the focus no longer selects the name. */
  const typed = useRef(false)
  const invalid = request.validate?.(value) ?? null
  const error = invalid || failed
  const submit = async () => {
    if (invalid !== null || busy) return
    setBusy(true)
    try {
      await request.submit(request.validate ? value : value.trim())
      onClose()
    } catch (err) {
      setFailed(errorMessage(err))
      setBusy(false)
    }
  }
  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{request.title}</DialogTitle>
        {request.description ? <DialogDescription>{request.description}</DialogDescription> : <DialogDescription className="sr-only">{request.label}</DialogDescription>}
      </DialogHeader>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="flex flex-col gap-1.5">
          <Input
            autoFocus
            aria-label={request.label}
            aria-invalid={!!error}
            aria-describedby={error ? 'rename-error' : undefined}
            value={value}
            onChange={(e) => {
              typed.current = true
              setValue(e.target.value)
              setFailed('')
            }}
            onFocus={(e) => {
              if (typed.current) return
              const field = e.currentTarget
              // After the dialog's focus trap, which selects it all whenever it gives the focus back.
              requestAnimationFrame(() => !typed.current && field.setSelectionRange(...(request.select ?? [0, field.value.length])))
            }}
          />
          {error && (
            <p id="rename-error" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={invalid !== null || busy}>
            Rename
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
