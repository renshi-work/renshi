import { useState } from 'react'
import { PlusIcon, XIcon } from 'lucide-react'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Input } from '@renshi/design/components/input'

/** Model ids an agent's connection offers in the model pickers: chips to remove, a field to add one. */
export function ModelListEditor({
  models,
  placeholder,
  onChange
}: {
  models: string[]
  placeholder: string
  onChange: (models: string[]) => void
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const id = draft.trim()
    if (!id) return
    if (!models.includes(id)) onChange([...models, id])
    setDraft('')
  }

  return (
    <div className="flex flex-col gap-2">
      {models.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {models.map((id) => (
            <Badge key={id} variant="secondary">
              <span className="font-mono">{id}</span>
              <button
                type="button"
                aria-label={`Remove ${id}`}
                className="-mr-1 rounded-sm opacity-60 hover:opacity-100"
                onClick={() => onChange(models.filter((m) => m !== id))}
              >
                <XIcon />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          aria-label="Model id"
          variant="mono"
          className="flex-1"
          spellCheck={false}
          placeholder={placeholder}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <Button variant="outline" disabled={!draft.trim()} onClick={add}>
          <PlusIcon data-icon="inline-start" />
          Add model
        </Button>
      </div>
    </div>
  )
}
