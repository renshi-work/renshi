import { useState, type ReactNode } from 'react'
import { Field, FieldError, FieldLabel } from '@renshi/design/components/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Kbd } from '@renshi/design/components/kbd'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { storeExtensionId } from '../../../shared'

/**
 * "Paste a store link…" (4c): one field under Add extension, Enter. `onLink` reads the extension (`prepare`) and shows
 * the consent; the field waits meanwhile and says what went wrong under itself. `children`: the button it hangs from.
 */
export function PasteStoreLink({
  open,
  onOpenChange,
  onLink,
  children
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onLink: (link: string) => Promise<void>
  children: ReactNode
}) {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const close = (next: boolean) => {
    if (next) return onOpenChange(true)
    if (busy) return
    setLink('')
    setError('')
    onOpenChange(false)
  }
  const submit = async () => {
    if (!link.trim() || busy) return
    if (!storeExtensionId(link)) return setError('That is not a Chrome Web Store link. Copy it from the extension’s page in the store.')
    setBusy(true)
    setError('')
    try {
      await onLink(link.trim())
      setBusy(false)
      setLink('')
      onOpenChange(false)
    } catch (err) {
      setBusy(false)
      setError(errorMessage(err))
    }
  }
  return (
    <Popover open={open} onOpenChange={close}>
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent align="start" className="w-105">
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor="extension-store-link">
            Chrome Web Store link
          </FieldLabel>
          <InputGroup>
            <InputGroupInput
              id="extension-store-link"
              variant="mono"
              autoFocus
              spellCheck={false}
              placeholder="chromewebstore.google.com/detail/…"
              value={link}
              disabled={busy}
              aria-invalid={!!error || undefined}
              onChange={(e) => {
                setLink(e.target.value)
                setError('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit()
              }}
            />
            <InputGroupAddon align="inline-end">{busy ? <Spinner aria-label="Reading the extension" /> : <Kbd>↵</Kbd>}</InputGroupAddon>
          </InputGroup>
          {error && <FieldError size="sm">{error}</FieldError>}
        </Field>
      </PopoverContent>
    </Popover>
  )
}
