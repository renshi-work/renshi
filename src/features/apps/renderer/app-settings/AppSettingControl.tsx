import { useState } from 'react'
import { settingValue, type AppSettingDef, type AppSettingValue, type AppSettingValues, type AppSource } from '../../shared'
import { FieldError } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Spinner } from '@renshi/design/components/spinner'
import { Switch } from '@renshi/design/components/switch'
import { saveSettings } from '@/hooks/use-settings'
import { useSettingChoices } from './use-setting-choices'

/** The Select's value for "nothing set" (a Radix Select item cannot be ''). */
const UNSET = '\0unset'

export interface AppSettingOf {
  /** The app running: an installation, or a preview (its server.ts gives the choices). */
  source: AppSource
  /** Whose values: an installation's id, or the preview's holder id. */
  holderId: string
  values: AppSettingValues | undefined
}

/** One setting of an app, drawn by Renshi: a text, a choice or a switch. Each change is kept at once, and the app's pages follow it. */
export function AppSettingControl({ of, field, project, id, label }: { of: AppSettingOf; field: AppSettingDef; project?: string; id?: string; label: string }) {
  const value = settingValue(field, of.values, project)
  const save = (next: AppSettingValue | null) =>
    saveSettings({ type: 'app.setting', installation: of.holderId, id: field.id, ...(field.per === 'project' && project !== undefined && { project }), value: next })

  if (field.type === 'switch') return <Switch id={id} aria-label={label} checked={value === true} onCheckedChange={save} />
  const text = typeof value === 'string' ? value : ''
  if (field.type === 'choice') return <ChoiceSelect of={of} field={field} project={project} id={id} label={label} value={text} onChange={save} />
  return <TextField key={text} id={id} label={label} value={text} placeholder={field.empty} onCommit={save} />
}

/** Kept as the field is left or ↵, so each letter does not reach the app. */
function TextField({ id, label, value, placeholder, onCommit }: { id?: string; label: string; value: string; placeholder?: string; onCommit: (value: string | null) => void }) {
  const [draft, setDraft] = useState(value)
  const commit = () => draft.trim() !== value && onCommit(draft.trim() || null)
  return (
    <Input
      id={id}
      aria-label={label}
      className="h-8 w-full"
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

function ChoiceSelect({ of, field, project, id, label, value, onChange }: { of: AppSettingOf; field: AppSettingDef; project?: string; id?: string; label: string; value: string; onChange: (value: string | null) => void }) {
  const [opens, setOpens] = useState(0)
  // Read as it opens; before, only when the value's own words must be known.
  const { choices, loading, error } = useSettingChoices(of.source, field, project, Math.max(opens, value ? 1 : 0))
  const empty = field.empty ?? 'Not set'
  const chosen = choices.find((c) => c.value === value)
  // One that is no longer a choice (a file that went) still says what is set.
  const listed = value && !chosen ? [...choices, { value }] : choices
  return (
    <div className="flex w-full min-w-0 flex-col gap-1.5">
      <Select value={value || UNSET} onOpenChange={(open) => open && setOpens((n) => n + 1)} onValueChange={(next) => onChange(next === UNSET ? null : next)}>
        <SelectTrigger id={id} aria-label={label} className="w-full">
          <SelectValue>
            <span className="truncate">{value ? (chosen?.label ?? value) : empty}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          <SelectItem value={UNSET}>{empty}</SelectItem>
          {listed.map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              <span className="min-w-0 truncate">{choice.label ?? choice.value}</span>
              {'hint' in choice && choice.hint && <span className="ml-auto shrink-0 pl-4 text-xs text-muted-foreground">{choice.hint}</span>}
            </SelectItem>
          ))}
          {loading && (
            <div className="flex items-center gap-2 px-1.5 py-1 text-sm text-muted-foreground">
              <Spinner />
              Looking…
            </div>
          )}
        </SelectContent>
      </Select>
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}
