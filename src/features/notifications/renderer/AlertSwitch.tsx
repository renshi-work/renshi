import { Switch } from '@renshi/design/components/switch'

/**
 * One switch of the Notifications page's columns. While a wider one is off it is disabled and shown off (it does
 * nothing then); its own value is kept and shows again once the wider one is back on.
 */
export function AlertSwitch({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <span className="flex w-17 shrink-0 justify-center">
      <Switch aria-label={label} checked={checked && !disabled} disabled={disabled} onCheckedChange={onChange} />
    </span>
  )
}
