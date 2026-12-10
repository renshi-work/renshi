import type { ConnectorAccess } from '../../shared'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'

const LABELS: Record<ConnectorAccess, string> = { allow: 'Allow', ask: 'Ask', off: 'Off' }

/**
 * Allow / Ask / Off for one tool of a connector, or for a group of them: a group whose tools differ shows no
 * value and reads "Set all".
 */
export function ConnectorAccessSelect({
  value,
  onChange,
  label
}: {
  value: ConnectorAccess | undefined
  onChange: (value: ConnectorAccess) => void
  /** For screen readers: "Save issue", "Every write and delete tool". */
  label: string
}) {
  return (
    <Select value={value ?? ''} onValueChange={(v) => onChange(v as ConnectorAccess)}>
      <SelectTrigger size="sm" className="w-24" aria-label={label}>
        <SelectValue placeholder="Set all" />
      </SelectTrigger>
      <SelectContent align="end">
        {(Object.keys(LABELS) as ConnectorAccess[]).map((access) => (
          <SelectItem key={access} value={access}>
            {LABELS[access]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
