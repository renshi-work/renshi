import { LockIcon } from 'lucide-react'
import type { AppShareTarget } from '../../shared'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'

export type NewAppRepository = Extract<AppShareTarget, { kind: 'new' }>

/** The repository Renshi makes on GitHub for an app: where, its name, and for whom. */
export function NewAppRepositoryFields({
  login,
  owners,
  value,
  onChange
}: {
  /** The account signed in to the GitHub CLI: the owners are the ones it can create repositories for. */
  login: string
  owners: string[]
  value: NewAppRepository
  onChange: (value: NewAppRepository) => void
}) {
  return (
    <>
      <Field>
        <FieldLabel htmlFor="share-name">New repository</FieldLabel>
        <div className="flex items-center gap-2">
          <Select value={value.owner} onValueChange={(owner) => onChange({ ...value, owner })}>
            <SelectTrigger aria-label="Owner" className="max-w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                <SelectLabel>Signed in to GitHub as {login}</SelectLabel>
                {owners.map((owner) => (
                  <SelectItem key={owner} value={owner}>
                    {owner}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <span className="text-muted-foreground">/</span>
          <Input
            id="share-name"
            autoFocus
            spellCheck={false}
            value={value.name}
            // GitHub's own rule: what is not a letter, a digit, "-", "_" or "." becomes a dash.
            onChange={(e) => onChange({ ...value, name: e.target.value.replace(/[^\w.-]+/g, '-') })}
          />
        </div>
      </Field>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={0}
        aria-label="Who can see it"
        value={value.visibility}
        onValueChange={(visibility) => visibility && onChange({ ...value, visibility: visibility as NewAppRepository['visibility'] })}
      >
        <ToggleGroupItem value="private">
          <LockIcon />
          Private
        </ToggleGroupItem>
        <ToggleGroupItem value="public">Public</ToggleGroupItem>
      </ToggleGroup>
    </>
  )
}
