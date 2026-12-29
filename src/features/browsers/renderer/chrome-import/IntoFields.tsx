import { FieldError } from '@renshi/design/components/field'
import { Label } from '@renshi/design/components/label'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@renshi/design/components/input-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { BrowserKindMark } from '../BrowserKindMark'

/** Where the import goes, as the dialog holds it while it is open. */
export interface IntoChoice {
  mode: 'new' | 'existing'
  /** The new identity's name (the profile's, changeable). */
  name: string
  /** The name was typed over: the profile's no longer replaces it. */
  edited: boolean
  /** The identity that exists, picked from the list. */
  existing: string
}

/**
 * The Into row (3, 3b): "New identity | An identity that exists"; New → a Name field filled with the profile's name
 * (refused inline when an identity has it), An identity that exists → the identities, each with its projects.
 */
export function IntoFields({
  into,
  onChange,
  identities,
  profileName,
  nameError
}: {
  into: IntoChoice
  onChange: (into: IntoChoice) => void
  identities: { id: string; name: string; projects: string[] }[]
  profileName: string
  nameError: string | null
}) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
      <Label id="chrome-import-into">Into</Label>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        spacing={0}
        aria-labelledby="chrome-import-into"
        className="w-full"
        value={into.mode}
        onValueChange={(mode) => mode && onChange({ ...into, mode: mode as IntoChoice['mode'] })}
      >
        <ToggleGroupItem value="new" className="flex-1">
          New identity
        </ToggleGroupItem>
        <ToggleGroupItem value="existing" className="flex-1" disabled={!identities.length}>
          An identity that exists
        </ToggleGroupItem>
      </ToggleGroup>
      {into.mode === 'new' ? (
        <>
          <Label htmlFor="chrome-import-name">Name</Label>
          <InputGroup>
            <InputGroupInput
              id="chrome-import-name"
              aria-invalid={!!nameError || undefined}
              aria-describedby={nameError ? 'chrome-import-name-error' : undefined}
              spellCheck={false}
              maxLength={40}
              value={into.name}
              onChange={(e) => onChange({ ...into, name: e.target.value, edited: true })}
            />
            {into.name === profileName && (
              <InputGroupAddon align="inline-end">
                <InputGroupText>From the Chrome profile</InputGroupText>
              </InputGroupAddon>
            )}
          </InputGroup>
          {nameError && (
            <FieldError id="chrome-import-name-error" size="sm" className="col-start-2">
              {nameError}
            </FieldError>
          )}
        </>
      ) : (
        <>
          <Label htmlFor="chrome-import-identity">Identity</Label>
          <Select value={into.existing} onValueChange={(existing) => onChange({ ...into, existing })}>
            <SelectTrigger id="chrome-import-identity" className="w-full min-w-0">
              <SelectValue placeholder="Pick an identity" />
            </SelectTrigger>
            <SelectContent>
              {identities.map((identity) => (
                <SelectItem key={identity.id} value={identity.id}>
                  <BrowserKindMark kind="identity" />
                  <span className="truncate font-medium">{identity.name}</span>
                  <span className="truncate text-muted-foreground">{identity.projects.length ? identity.projects.join(', ') : 'No project'}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </>
      )}
    </div>
  )
}
