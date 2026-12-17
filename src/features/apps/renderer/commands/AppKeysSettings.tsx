import { useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { FieldDescription, FieldLegend, FieldSet } from '@renshi/design/components/field'
import type { AppInstallation } from '../../shared'
import { KeysKbd } from '@/components/KeysKbd'
import { useSettings } from '@/hooks/use-settings'
import { AppLogo } from '../AppLogo'
import { useAppIcons } from '../use-app-icons'
import { useSavedKeys } from './store'

/** Rows shown before "All N of ‹App›'s keys". */
const FIRST_ROWS = 8

/**
 * Settings → Shortcuts after Renshi's own: each installation's keys, under its logo and name, as its pages declared them
 * the last time they were open (`useCommands`, kept per installation). An app never opened, or one with no keys, is not
 * listed.
 */
export function AppKeysSettings() {
  const settings = useSettings()
  const icons = useAppIcons()
  return (settings.apps ?? []).map((installation) => <InstallationKeys key={installation.id} installation={installation} icon={icons[installation.app]} />)
}

function InstallationKeys({ installation, icon }: { installation: AppInstallation; icon?: string }) {
  const { groups } = useSavedKeys(installation.id)
  const [all, setAll] = useState(false)
  // One command per label: the same action declared on two pages is one row.
  const seen = new Set<string>()
  const rows = groups.flatMap((g) => g.commands).filter((c) => !seen.has(c.label) && !!seen.add(c.label))
  if (!rows.length) return null
  const shown = all ? rows : rows.slice(0, FIRST_ROWS)
  return (
    <FieldSet className="gap-1 py-5">
      <FieldLegend variant="label">
        <span className="flex items-center gap-2">
          <AppLogo icon={icon} name={installation.name} />
          {installation.name}
        </span>
      </FieldLegend>
      <FieldDescription>On its pages only, never while you type in a field.</FieldDescription>
      {shown.map((row) => (
        <div key={row.label} className="flex items-center justify-between gap-4 py-1.5 text-sm">
          <span>{row.label}</span>
          <KeysKbd keys={row.keys} />
        </div>
      ))}
      {rows.length > FIRST_ROWS && (
        <Button variant="link" size="inline" className="mt-1 self-start" onClick={() => setAll(!all)}>
          {all ? 'Fewer keys' : `All ${rows.length} of ${installation.name}’s keys`}
        </Button>
      )}
    </FieldSet>
  )
}
