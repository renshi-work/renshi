import { ChevronDownIcon, ShieldCheckIcon, ShieldHalfIcon, ShieldIcon, ShieldOffIcon } from 'lucide-react'
import { AUTO_MODE, agentPermission } from '../shared'
import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { IconOnlyTooltip } from '@/components/IconOnlyTooltip'
import { PERMISSIONS } from './pickers'

const ICONS: Record<PermissionMode, typeof ShieldIcon> = { ask: ShieldIcon, acceptEdits: ShieldCheckIcon, auto: ShieldHalfIcon, bypass: ShieldOffIcon }

/** How much the agent may do without asking, next to the model picker. In a narrow composer (`@container`) its button is the icon alone, named in a tooltip. */
export function PermissionsMenu({
  value,
  provider,
  disabled,
  onChange
}: {
  value: PermissionMode
  provider: ProviderId
  disabled?: boolean
  onChange: (mode: PermissionMode) => void
}) {
  // What the agent runs with: Auto is Auto-accept edits for an agent without it, and only offered to those with it.
  const mode = agentPermission(provider, value)
  const current = PERMISSIONS.find((p) => p.id === mode) ?? PERMISSIONS[0]
  const offered = PERMISSIONS.filter((p) => p.id !== 'auto' || AUTO_MODE[provider])
  const Icon = ICONS[current.id]
  const label = `Permissions: ${current.label}`
  return (
    <DropdownMenu>
      <IconOnlyTooltip label={label}>
        <DropdownMenuTrigger asChild>
          <Button variant="quiet" size="xs" className="@max-lg:w-6 @max-lg:has-data-icon:px-0" disabled={disabled} aria-label={label}>
            <Icon data-icon="inline-start" />
            <span className="hidden @lg:inline">{current.label}</span>
            <ChevronDownIcon data-icon="inline-end" className="hidden @lg:block" />
          </Button>
        </DropdownMenuTrigger>
      </IconOnlyTooltip>
      <DropdownMenuContent align="start" side="top" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Permissions</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={mode} onValueChange={(v) => onChange(v as PermissionMode)}>
            {offered.map((p) => (
              <DropdownMenuRadioItem key={p.id} value={p.id} className="flex-col items-start gap-0.5">
                {p.label}
                <span className="text-xs text-muted-foreground">{p.hint[provider]}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
