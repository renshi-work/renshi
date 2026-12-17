import { useState, type ComponentProps } from 'react'
import { FolderOpenIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Field, FieldError } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { systemClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'

/**
 * A folder: typed (saved on blur or Enter) or picked with Browse…. `onCommit` may reject (a relative path, say): its
 * message shows under the field until the next commit.
 */
export function PathInput({ value, placeholder, onCommit }: { value: string; placeholder: string; onCommit: (v: string) => Promise<unknown> }) {
  const [error, setError] = useState('')
  const commit = (path: string) => {
    setError('')
    onCommit(path).catch((err) => setError(errorMessage(err)))
  }
  return (
    <Field data-invalid={!!error || undefined}>
      <div className="flex gap-2">
        <CommitInput key={value} variant="mono" className="flex-1" value={value} placeholder={placeholder} invalid={!!error} onCommit={commit} />
        <Button
          variant="outline"
          onClick={async () => {
            const dir = await systemClient.pickFolder()
            if (dir) commit(dir)
          }}
        >
          <FolderOpenIcon data-icon="inline-start" />
          Browse…
        </Button>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </Field>
  )
}

/** Saves on blur or Enter. Key it by `value` so outside changes reset the draft. */
export function CommitInput({
  value,
  placeholder,
  variant,
  className,
  invalid,
  onCommit
}: {
  value: string
  placeholder: string
  variant?: ComponentProps<typeof Input>['variant']
  className?: string
  invalid?: boolean
  onCommit: (v: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const commit = () => draft.trim() !== value && onCommit(draft.trim())
  return (
    <Input
      variant={variant}
      className={className}
      aria-invalid={invalid || undefined}
      spellCheck={false}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}
