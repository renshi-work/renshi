import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'

export type HintOptions<T extends string> = Record<T, { label: string; hint: string }>

/** A choice whose options each say what they do, on a second line of the list only. */
export function HintSelect<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: HintOptions<T>; onChange: (value: T) => void }) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as T)}>
      <SelectTrigger size="sm" className="w-60" aria-label={label}>
        <SelectValue>{options[value].label}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end" className="w-72">
        <SelectGroup>
          {(Object.keys(options) as T[]).map((id) => (
            <SelectItem key={id} value={id} textValue={options[id].label}>
              <span className="flex flex-col whitespace-normal">
                {options[id].label}
                <span className="text-xs text-muted-foreground">{options[id].hint}</span>
              </span>
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
