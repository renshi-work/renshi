import { useState, type ReactElement } from 'react'
import { scopeLabel, type VariableScope } from '../../../shared/variables'
import { Button } from '@renshi/design/components/button'
import { Field, FieldError, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@renshi/design/components/popover'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'

/**
 * Enter a variable's value from the chat. The value goes straight to settings: never into the
 * transcript, never to the agent (which only learns the name was set, with the next message).
 * The scope is the one the agent declared it at; a value already set is never shown here.
 */
export function VariableValuePopover({
  project,
  variable,
  scope,
  description,
  set,
  onOpenSettings,
  children
}: {
  project: string
  variable: string
  scope: VariableScope
  description?: string
  /** A value reaches that scope already. */
  set: boolean
  onOpenSettings: () => void
  children: ReactElement
}) {
  const settings = useSettings()
  const [open, setOpen] = useState(false)
  const [changing, setChanging] = useState(false)
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const editing = !set || changing

  const save = () => {
    if (!value) return
    setError('')
    applySettings({ type: 'variable.set', project, scope, key: variable, value })
      .then(() => {
        setValue('')
        setChanging(false)
        setOpen(false)
      })
      .catch((err) => setError(errorMessage(err)))
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) {
          setValue('')
          setChanging(false)
        }
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-80">
        <PopoverHeader>
          <PopoverTitle className="font-mono">{variable}</PopoverTitle>
          {description && <PopoverDescription>{description}</PopoverDescription>}
        </PopoverHeader>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Scope</span>
          <span>{scopeLabel(scope, settings.projects[project])}</span>
        </div>
        <form
          className="flex flex-col gap-2.5"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          {editing ? (
            <Field>
              <FieldLabel htmlFor={`value-${variable}`} className="sr-only">
                Value
              </FieldLabel>
              <Input
                id={`value-${variable}`}
                type="password"
                autoComplete="off"
                autoFocus
                placeholder={set ? 'New value' : 'Value'}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
              {error && <FieldError>{error}</FieldError>}
            </Field>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-muted-foreground" aria-label="Value set">
                ••••••••
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setChanging(true)}>
                Change value
              </Button>
            </div>
          )}
          <div className="flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false)
                onOpenSettings()
              }}
            >
              Open in Settings
            </Button>
            {editing && (
              <Button type="submit" size="sm" disabled={!value}>
                Save ↵
              </Button>
            )}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
