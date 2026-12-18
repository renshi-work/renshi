import { PlusIcon } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '@renshi/design/components/select'

/** A variable an environment's sessions get, where it is set and whether it has a value. */
export interface AvailableVariable {
  key: string
  source: 'environment' | 'project' | 'global'
  empty: boolean
}

const GROUPS: { source: AvailableVariable['source']; label: string }[] = [
  { source: 'environment', label: 'This environment' },
  { source: 'project', label: 'All environments' },
  { source: 'global', label: 'All projects' }
]

const NEW = '\u0000new'

/**
 * Picks one of the environment's variables, grouped by where it is set, or creates a new one.
 * Invalid while nothing is picked, the variable is gone or it has no value.
 */
export function VariableSelect({
  label,
  value,
  variables,
  onChange,
  onCreate
}: {
  label: string
  /** Variable name; empty while none is picked. */
  value: string
  variables: AvailableVariable[]
  onChange: (key: string) => void
  /** Adds a new variable for this field and picks it. */
  onCreate: () => void
}) {
  const current = variables.find((v) => v.key === value)
  return (
    <Select value={value} onValueChange={(key) => (key === NEW ? onCreate() : onChange(key))}>
      <SelectTrigger aria-label={label} aria-invalid={!current || current.empty} className="w-full">
        <SelectValue placeholder={<span className="font-mono text-xs">{`${label} variable`}</span>} />
      </SelectTrigger>
      <SelectContent>
        {value && !current && (
          <SelectGroup>
            <SelectLabel>Missing</SelectLabel>
            <SelectItem value={value}>
              <span className="font-mono text-xs">{value}</span>
            </SelectItem>
          </SelectGroup>
        )}
        {GROUPS.map(({ source, label: groupLabel }) => {
          const items = variables.filter((v) => v.source === source)
          if (!items.length) return null
          return (
            <SelectGroup key={source}>
              <SelectLabel>{groupLabel}</SelectLabel>
              {items.map((v) => (
                <SelectItem key={v.key} value={v.key}>
                  <span className="font-mono text-xs">{v.key}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          )
        })}
        {variables.length > 0 && <SelectSeparator />}
        <SelectItem value={NEW}>
          <PlusIcon />
          New variable
        </SelectItem>
      </SelectContent>
    </Select>
  )
}
