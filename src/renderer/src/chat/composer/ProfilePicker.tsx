import { BotIcon, ChevronDownIcon, Settings2Icon } from 'lucide-react'
import { NO_PROFILE, allProfiles, resolveProfile } from '../../../../shared/profiles'
import type { AgentProfile } from '../../../../shared/core/profiles'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { IconOnlyTooltip } from '@/components/IconOnlyTooltip'
import { useSettings } from '@/hooks/use-settings'

/**
 * Which profile (instructions and app tools) the chat's agent runs with, next to the model picker. "No profile"
 * (last) runs Claude Code, Codex, Copilot or DeepSeek with only what the user set up in Renshi (the project's settings, the
 * chat's tickets). A started chat keeps its profile (`freezeChatProfile`): a static label then, in the same place. In
 * a narrow composer (`@container`) the menu's button is its icon alone, named in a tooltip, and the static label hides, as it does
 * when a full row leaves no room for its name.
 */
export function ProfilePicker({
  value,
  disabled,
  fixed,
  onChange,
  onManage
}: {
  /** An AgentProfile id; one that no longer exists shows the profile standing in for it. */
  value: string | undefined
  disabled?: boolean
  /** The profile the started chat keeps (`ChatMeta.profileSnapshot`): its name, not a menu. */
  fixed?: AgentProfile
  onChange: (id: string) => void
  /** Opens Settings → Profiles. */
  onManage?: () => void
}) {
  const settings = useSettings()
  const profiles = allProfiles(settings)
  const current = fixed ?? resolveProfile(settings, value)
  const name = <span data-label className="hidden max-w-32 truncate @lg:block">{current.name}</span>
  const label = `Profile: ${current.name}`
  if (fixed) {
    return (
      // Never a bare icon: without room for a readable name (`basis-14`), icon and name wrap under the one line shown.
      <span
        role="img"
        aria-label={label}
        className="hidden h-6 min-w-0 flex-wrap overflow-hidden text-xs text-muted-foreground before:h-6 @lg:flex"
      >
        <span className="flex h-6 max-w-max min-w-0 grow basis-14 items-center gap-1 pr-2 pl-1.5">
          <BotIcon className="size-3 shrink-0" />
          {name}
        </span>
      </span>
    )
  }
  return (
    <DropdownMenu>
      <IconOnlyTooltip label={label}>
        <DropdownMenuTrigger asChild>
          <Button variant="quiet" size="xs" className="min-w-0 shrink @max-lg:w-6 @max-lg:has-data-icon:px-0" disabled={disabled} aria-label={label}>
            <BotIcon data-icon="inline-start" />
            {name}
            <ChevronDownIcon data-icon="inline-end" className="hidden @lg:block" />
          </Button>
        </DropdownMenuTrigger>
      </IconOnlyTooltip>
      <DropdownMenuContent align="start" side="top" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Profile</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={current.id} onValueChange={onChange}>
            {[...profiles, NO_PROFILE].map((p) => (
              <DropdownMenuRadioItem key={p.id} value={p.id} className="flex-col items-start gap-0.5">
                {p.name}
                {p.description && <span className="text-xs text-muted-foreground">{p.description}</span>}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {onManage && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={onManage}>
                <Settings2Icon />
                Manage profiles…
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
