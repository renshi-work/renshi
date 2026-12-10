import { Switch } from '@renshi/design/components/switch'

/** One switch of the Notifications page's columns. Off limits while a wider one is off, it keeps its own value. */
export function AlertSwitch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <span className="flex w-17 shrink-0 justify-center">
      <Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </span>
  )
}
