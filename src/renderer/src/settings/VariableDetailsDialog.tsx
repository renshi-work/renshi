import { useState } from 'react'
import { APP_VARIABLE_PREFIX, isAppVariableName } from '../../../shared/core/app-variables'
import { VARIABLE_NAME, type VariableScope } from '../../../shared/variables'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Switch } from '@renshi/design/components/switch'

/** A place a value can go; scopes sharing a `group` (the project's name) are listed together under it. */
export interface ScopeChoice {
  scope: VariableScope
  label: string
  group?: string
}

/** The scope choices of a select: each group under its label, then the ungrouped ones after a separator. */
export function ScopeSelectItems({ scopes }: { scopes: ScopeChoice[] }) {
  const groups = [...new Set(scopes.map((s) => s.group).filter((g): g is string => !!g))]
  const loose = scopes.filter((s) => !s.group)
  const item = (s: ScopeChoice) => (
    <SelectItem key={s.scope} value={s.scope}>
      {s.label}
    </SelectItem>
  )
  return (
    <>
      {groups.map((group) => (
        <SelectGroup key={group}>
          <SelectLabel>{group}</SelectLabel>
          {scopes.filter((s) => s.group === group).map(item)}
        </SelectGroup>
      ))}
      {groups.length > 0 && loose.length > 0 && <SelectSeparator />}
      {loose.length > 0 && <SelectGroup>{loose.map(item)}</SelectGroup>}
    </>
  )
}

export interface VariableDetails {
  key: string
  description: string
  secret: boolean
  /** Add only: where the value goes. */
  scope?: VariableScope
  value?: string
}

/**
 * Adds a variable (name, what it is for, secret, where and its value) or edits one's name,
 * description and secrecy, which hold for every scope it is saved at.
 */
export function VariableDetailsDialog({
  open,
  onOpenChange,
  initial,
  scopes,
  taken,
  onSave
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Editing this variable; adding a new one when unset. */
  initial?: { key: string; description?: string; secret: boolean }
  /** Add only: where the value can go (the select is hidden when there is one). */
  scopes?: ScopeChoice[]
  /** Names already used. */
  taken: string[]
  onSave: (details: VariableDetails) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {open && <DetailsForm initial={initial} scopes={scopes} taken={taken} onSave={onSave} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function DetailsForm({
  initial,
  scopes,
  taken,
  onSave,
  onCancel
}: {
  initial?: { key: string; description?: string; secret: boolean }
  scopes?: ScopeChoice[]
  taken: string[]
  onSave: (details: VariableDetails) => void
  onCancel: () => void
}) {
  const [key, setKey] = useState(initial?.key ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [secret, setSecret] = useState(initial?.secret ?? true)
  const [scope, setScope] = useState<VariableScope | undefined>(scopes?.[0]?.scope)
  const [value, setValue] = useState('')
  const name = key.trim()
  const error = !name
    ? null
    : !VARIABLE_NAME.test(name)
      ? 'Letters, digits and _, not starting with a digit'
      : name !== initial?.key && taken.includes(name)
        ? 'A variable with this name exists'
        : name !== initial?.key && isAppVariableName(name)
          ? `Names starting with ${APP_VARIABLE_PREFIX} are set by Renshi`
          : null
  const submit = () => {
    if (!name || error) return
    onSave({ key: name, description: description.trim(), secret, ...(!initial && { scope, value }) })
    onCancel()
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <DialogHeader>
        <DialogTitle>{initial ? `Edit ${initial.key}` : 'Add variable'}</DialogTitle>
      </DialogHeader>
      <FieldGroup className="gap-4">
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor="variable-name">Name</FieldLabel>
          <Input
            id="variable-name"
            autoFocus
            aria-invalid={!!error}
            className="font-mono text-xs"
            placeholder="API_KEY"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          {error && <FieldError>{error}</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor="variable-description">Description</FieldLabel>
          <Input
            id="variable-description"
            placeholder="What it is for"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="variable-secret">Secret</FieldLabel>
            <FieldDescription>The agent gets the name, never the value.</FieldDescription>
          </FieldContent>
          <Switch id="variable-secret" checked={secret} onCheckedChange={setSecret} />
        </Field>
        {!initial && scopes && scopes.length > 1 && (
          <Field>
            <FieldLabel>Set in</FieldLabel>
            <Select value={scope} onValueChange={(s) => setScope(s as VariableScope)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <ScopeSelectItems scopes={scopes} />
              </SelectContent>
            </Select>
          </Field>
        )}
        {!initial && (
          <Field>
            <FieldLabel htmlFor="variable-value">Value</FieldLabel>
            <Input
              id="variable-value"
              className="font-mono text-xs"
              type={secret ? 'password' : 'text'}
              spellCheck={false}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </Field>
        )}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name || !!error}>
          {initial ? 'Save' : 'Add'}
        </Button>
      </DialogFooter>
    </form>
  )
}
