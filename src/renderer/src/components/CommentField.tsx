import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { Textarea } from '@renshi/design/components/textarea'
import { AddToChatButton } from '@/chat/AddToChatButton'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { chatTargetKey, chatsFull, useChatTargets } from '@/chat/chat-targets'
import { ariaShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

/** The field a comment is written in, with Cancel and its submit button (⌘↵); Esc cancels. */
export function CommentField({
  initial = '',
  placeholder,
  autoFocus,
  submitLabel = 'Save',
  chooseChat = false,
  onChange,
  onSubmit,
  onCancel
}: {
  initial?: string
  placeholder?: string
  autoFocus?: boolean
  /** The submit button without `chooseChat`. */
  submitLabel?: string
  /** The submit button picks the chat the comment goes to (`AddToChatButton`). */
  chooseChat?: boolean
  /** `chat`: nothing for the chat on screen, the chat picked, or null for a new one. */
  onSubmit: (body: string, chat?: ChatId | null) => void
  onCancel?: () => void
  /** Each change of the text (a caller keeping what was written when the field goes away). */
  onChange?: (value: string) => void
}) {
  const targets = useChatTargets()
  const choice = chooseChat && !!targets
  const [value, setValue] = useState(initial)
  const [menuOpen, setMenuOpen] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  // A comment being edited takes the caret after its text, not before it (the field's focus keeps this selection).
  useLayoutEffect(() => {
    const el = field.current
    if (autoFocus && el) el.setSelectionRange(el.value.length, el.value.length)
    // Only when it opens: later renders must not move the caret.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const submit = (chat?: ChatId | null) => {
    const body = value.trim()
    if (body) onSubmit(body, chat)
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const key = chatTargetKey(e)
    if (key) {
      e.preventDefault()
      if (key === 'default' || !choice) submit()
      else if (key === 'menu') setMenuOpen(!!value.trim())
      else if (!chatsFull(targets)) submit(null)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onCancel?.()
    }
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Textarea
        ref={field}
        rows={2}
        autoFocus={autoFocus}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder ?? 'Comment'}
        textSize="xs"
        className="min-h-14 resize-none"
        onChange={(e) => {
          setValue(e.target.value)
          onChange?.(e.target.value)
        }}
        onKeyDown={onKey}
      />
      <div className="flex items-center gap-1">
        {onCancel && (
          <Button variant="ghost" size="xs" className="ml-auto" onClick={onCancel}>
            Cancel
          </Button>
        )}
        {chooseChat ? (
          <span className={cn(!onCancel && 'ml-auto')}>
            <AddToChatButton
              size="xs"
              disabled={!value.trim()}
              menuOpen={menuOpen}
              onMenuOpenChange={setMenuOpen}
              onAdd={submit}
            />
          </span>
        ) : (
          <Button
            size="xs"
            disabled={!value.trim()}
            className={cn(!onCancel && 'ml-auto')}
            aria-keyshortcuts={ariaShortcut('mod+enter')}
            onClick={() => submit()}
          >
            {submitLabel}
            <ButtonShortcut keys="mod+enter" />
          </Button>
        )}
      </div>
    </div>
  )
}
