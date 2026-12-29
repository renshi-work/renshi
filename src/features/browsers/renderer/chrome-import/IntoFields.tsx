import { FieldError } from '@renshi/design/components/field'
import { Label } from '@renshi/design/components/label'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@renshi/design/components/input-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'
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
 * The Into row (3, 3b): "New identity | An identity that exists", a segmented control; New → a Name field filled with the profile's name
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
  const chosen = identities.find((i) => i.id === into.existing)
  const projectsOf = (identity: { projects: string[] }) => (identity.projects.length ? identity.projects.join(', ') : 'No project')
  // A segmented control: the field under it is the chosen side's panel (Name, or the identity list).
  return (
    <Tabs
      value={into.mode}
      onValueChange={(mode) => onChange({ ...into, mode: mode as IntoChoice['mode'] })}
      className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2"
    >
      <Label id="chrome-import-into">Into</Label>
      <TabsList aria-labelledby="chrome-import-into" className="w-full">
        <TabsTrigger value="new">New identity</TabsTrigger>
        <TabsTrigger value="existing" disabled={!identities.length}>
          An identity that exists
        </TabsTrigger>
      </TabsList>
      <TabsContent value="new" className="contents">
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
      </TabsContent>
      <TabsContent value="existing" className="contents">
        <Label htmlFor="chrome-import-identity">Identity</Label>
        <Select value={into.existing} onValueChange={(existing) => onChange({ ...into, existing })}>
          <SelectTrigger id="chrome-import-identity" className="w-full min-w-0">
            <SelectValue placeholder="Pick an identity">
              {chosen && (
                <>
                  <BrowserKindMark kind="identity" />
                  <span className="truncate font-medium">{chosen.name}</span>
                  <span className="truncate text-muted-foreground">{projectsOf(chosen)}</span>
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          {/* Below the field (3b), each identity's projects at the row's end. */}
          <SelectContent position="popper" align="start">
            {identities.map((identity) => (
              <SelectItem key={identity.id} value={identity.id} textValue={identity.name} className="*:[span]:last:min-w-0 *:[span]:last:flex-1">
                <BrowserKindMark kind="identity" />
                <span className="truncate font-medium">{identity.name}</span>
                <span className="ml-auto truncate pl-4 text-xs text-muted-foreground">{projectsOf(identity)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TabsContent>
    </Tabs>
  )
}
