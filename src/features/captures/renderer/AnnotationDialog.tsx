import { useState } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import type { ElementPick } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Textarea } from '@renshi/design/components/textarea'
import { AddToChatButton } from '@/chat/AddToChatButton'
import { shortUrl } from '@/lib/artifacts'
import { chatTargetKey, chatsFull, useChatTargets } from '@/chat/chat-targets'
import { errorMessage } from '@/lib/errors'

/** Where the comment goes: nothing for the chat on screen, a chat picked, or null for a new chat. */
export type SaveTarget = ChatId | null | undefined

/**
 * After the user picks an element in the browser: what should change about it. "Add to
 * message" attaches the comment to the next message of the chat on screen; with several open
 * chats its chevron (or ⇧⌘↵) picks another one or a new chat (⌥⌘↵).
 */
export function AnnotationDialog({
  pick,
  driver,
  onSave,
  onCancel
}: {
  pick: ElementPick | null
  /** The chat whose agent drives the browser, named in the chat menu. */
  driver?: ChatId
  onSave: (feedback: string, target: SaveTarget) => Promise<void>
  onCancel: () => void
}) {
  return (
    <Dialog open={!!pick} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-xl">{pick && <AnnotationForm pick={pick} driver={driver} onSave={onSave} onCancel={onCancel} />}</DialogContent>
    </Dialog>
  )
}

function AnnotationForm({
  pick,
  driver,
  onSave,
  onCancel
}: {
  pick: ElementPick
  driver?: ChatId
  onSave: (feedback: string, target: SaveTarget) => Promise<void>
  onCancel: () => void
}) {
  const targets = useChatTargets()
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const { page, element } = pick

  const save = async (target?: SaveTarget) => {
    if (!feedback.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await onSave(feedback, target)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <DialogHeader>
        <DialogTitle className="truncate pr-8">Comment on {element.description}</DialogTitle>
        <DialogDescription className="truncate">
          {shortUrl(page.url)} · {page.viewport.width}×{page.viewport.height}
        </DialogDescription>
      </DialogHeader>
      {pick.screenshot && (
        <img src={pick.screenshot} alt={`The page with ${element.description} outlined`} className="max-h-72 w-full rounded-md border object-contain" />
      )}
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="annotation-feedback">Comment</FieldLabel>
          <Textarea
            id="annotation-feedback"
            rows={4}
            autoFocus
            value={feedback}
            placeholder="For example: this button should stay disabled until the form is valid."
            onChange={(e) => setFeedback(e.target.value)}
            onKeyDown={(e) => {
              const key = chatTargetKey(e)
              if (!key) return
              e.preventDefault()
              if (key === 'default' || !targets) void save()
              else if (key === 'menu') setMenuOpen(!!feedback.trim())
              else if (!chatsFull(targets)) void save(null)
            }}
          />
          <FieldDescription className="break-all"><span className="font-mono">{element.selector}</span></FieldDescription>
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <AddToChatButton
          driver={driver}
          busy={busy}
          disabled={!feedback.trim()}
          menuOpen={menuOpen}
          onMenuOpenChange={setMenuOpen}
          onAdd={(target) => void save(target)}
        />
      </DialogFooter>
    </form>
  )
}
