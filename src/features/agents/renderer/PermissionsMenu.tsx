import { BoxIcon, ChevronDownIcon, ShieldCheckIcon, ShieldHalfIcon, ShieldIcon, ShieldOffIcon } from 'lucide-react'
import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { PROVIDER_IDS, SANDBOXED, agentPermission, modelCapabilities, permissionLabel, permissionModes, providerUsable } from '../shared'
import { PERMISSION_HINTS, permissionNote } from './pickers'
import { useCatalogs } from './use-catalogs'
import { useProviders } from './use-providers'

const ICONS: Record<PermissionMode, typeof ShieldIcon> = { ask: ShieldIcon, acceptEdits: ShieldCheckIcon, auto: ShieldHalfIcon, bypass: ShieldOffIcon }

/**
 * How much the agent may do without asking, next to the model picker: the modes this agent and model have. Its label
 * hides in a narrow composer (`@container`).
 */
export function PermissionsMenu({
  value,
  chosen,
  provider,
  model,
  fixed,
  disabled,
  onChange
}: {
  /** The mode the chat runs with. */
  value: PermissionMode
  /** The one the user chose, when this agent or model does not have it (`ChatMeta.chosenPermission`). */
  chosen?: PermissionMode
  provider: ProviderId
  model: string
  /** The conversation has started: the agent stays. */
  fixed?: boolean
  disabled?: boolean
  onChange: (mode: PermissionMode) => void
}) {
  const catalogs = useCatalogs()
  const providers = useProviders()
  const can = modelCapabilities(catalogs, provider, model)
  const mode = agentPermission(provider, value, can)
  const label = permissionLabel(provider, mode)
  const Icon = mode === 'ask' && SANDBOXED[provider] ? BoxIcon : ICONS[mode]
  const connected = PROVIDER_IDS.filter((id) => providerUsable(providers, id))
  const note = permissionNote(catalogs, { provider, model, mode, chosen, fixed }, connected)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="xs" disabled={disabled} title={PERMISSION_HINTS[provider][mode]} aria-label={`Permissions: ${label}`}>
          <Icon data-icon="inline-start" />
          <span className="hidden @lg:inline">{label}</span>
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Permissions</DropdownMenuLabel>
          {/* The mode in use picked again changes nothing: the choice kept for another agent stays. */}
          <DropdownMenuRadioGroup value={mode} onValueChange={(v) => v !== mode && onChange(v as PermissionMode)}>
            {permissionModes(provider, can).map((id) => (
              <DropdownMenuRadioItem key={id} value={id} className="flex-col items-start gap-0.5">
                {permissionLabel(provider, id)}
                <span className="text-xs text-muted-foreground">{PERMISSION_HINTS[provider][id]}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {note && (
          <>
            <DropdownMenuSeparator />
            <p className="px-1.5 py-1 text-xs text-muted-foreground">{note}</p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
