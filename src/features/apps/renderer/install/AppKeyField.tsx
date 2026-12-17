import { useState } from 'react'
import { isSecretKey, siteLabel, siteOf, type AppKeyDef } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

/**
 * One key an app asks for: its label (with the app's quiet `hint` after it), where to get it when the app gives a link,
 * the refusal or the app's `problem` under the field; a select when the app gives several `choices`. Of a link pasted
 * as a site, the site stays.
 */
export function AppKeyField({
  def,
  value,
  refused,
  placeholder,
  linkLabel,
  goesTo,
  hint,
  label,
  link,
  choices,
  autoFocus,
  onChange
}: {
  def: AppKeyDef
  value: string
  /** Why it was refused. */
  refused?: string
  placeholder?: string
  linkLabel: string
  /** A secret's hosts, as the user reads them: "api.linear.app, mcp.linear.app". */
  goesTo?: string
  /** A quiet word after the label ("Odoo 18 and earlier"). */
  hint?: string
  /** The app's label for it now, over the manifest's ("App password"). */
  label?: string
  /** The app's link for it now, over the manifest's, with its words ("Get one"). */
  link?: { label: string; url: string }
  /** Several values to pick from, instead of typing. */
  choices?: string[]
  autoFocus?: boolean
  onChange: (value: string) => void
}) {
  const id = `app-key-${def.name}`
  // A site is judged once it is written.
  const [editing, setEditing] = useState(false)
  const site = def.format === 'site' ? siteOf(value) : undefined
  const problem = refused ?? (def.format === 'site' && !editing && value.trim() && !site ? 'This is not a web address.' : undefined)
  return (
    <Field data-invalid={!!problem || undefined}>
      <div className="flex items-center justify-between">
        <FieldLabel htmlFor={id}>
          {label ?? def.label ?? def.name}
          {hint && <span className="font-normal text-muted-foreground">{hint}</span>}
        </FieldLabel>
        {(link?.url ?? def.link) && (
          <Button type="button" variant="link" size="inline-xs" onClick={() => report(systemClient.openExternal(link?.url ?? def.link!), 'Could not open the link')}>
            {link?.label ?? linkLabel}
          </Button>
        )}
      </div>
      {choices ? (
        <Select value={choices.includes(value) ? value : ''} onValueChange={onChange}>
          <SelectTrigger id={id} className="w-full" autoFocus={autoFocus} aria-invalid={!!problem || undefined}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice} value={choice}>
                {choice}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
      <Input
        id={id}
        type={isSecretKey(def) ? 'password' : 'text'}
        spellCheck={false}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-invalid={!!problem || undefined}
        value={value}
        onFocus={() => setEditing(true)}
        onBlur={() => {
          setEditing(false)
          if (site && siteLabel(site) !== value) onChange(siteLabel(site))
        }}
        onChange={(e) => onChange(e.target.value)}
      />
      )}
      {problem ? <FieldError>{problem}</FieldError> : def.description && <FieldDescription>{def.description}</FieldDescription>}
      {goesTo && <FieldDescription>Goes only to {goesTo}</FieldDescription>}
    </Field>
  )
}
