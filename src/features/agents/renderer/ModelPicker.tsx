import { useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon, SettingsIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { connectionModel, sessionDefaults } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@renshi/design/components/command'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Label } from '@renshi/design/components/label'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Separator } from '@renshi/design/components/separator'
import { Switch } from '@renshi/design/components/switch'
import { useProviders } from './use-providers'
import { useSettings } from '@/hooks/use-settings'
import { useCatalogs } from './use-catalogs'
import { effortLabel, modelCapabilities, modelChoices, modelLabel, providerName, providerUsable, type ModelValue } from '../shared'

/**
 * Model, effort and fast mode in one popover: "Opus 5.5 Medium ⌄". Always names the model
 * and effort in use, never "default". Only lists the models of the agent in use (`AgentPicker`
 * picks the agent), the loadout's ones of this agent first.
 */
export function ModelPicker({
  value,
  onChange,
  disabled,
  onEditDefaults,
  narrow
}: {
  value: ModelValue
  onChange: (patch: Partial<Pick<ModelValue, 'model' | 'effort' | 'fast'>>) => void
  disabled?: boolean
  onEditDefaults?: () => void
  /** Inside a narrow `@container` (the message box): effort and Fast drop from the button, a long model name truncates. */
  narrow?: boolean
}) {
  const [open, setOpen] = useState(false)
  const providers = useProviders()
  const settings = useSettings()
  const catalogs = useCatalogs()
  const { provider } = value
  const choices = modelChoices(
    catalogs,
    settings.connections,
    [
      // The agent's default, even one typed in settings.json outside the lists.
      { provider, id: sessionDefaults(settings, provider).model },
      { provider, id: value.model }
    ],
    provider
  )
  const { efforts, fast } = modelCapabilities(catalogs, provider, value.model)
  const name = providerName(provider)
  const heading = !providerUsable(providers, provider) && providers.length ? `${name} · not connected` : name
  // This agent's loadout models (Settings → Default models) its connection still offers, first.
  const loadout = settings.loadout.filter(
    (m) => m.provider === provider && connectionModel(settings.connections, provider, m.model) === m.model
  )
  const pick = (model: string, effort?: string) => {
    onChange({ model, ...(effort && { effort }) })
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="quiet" size="xs" className={cn(narrow && 'min-w-0 shrink')} disabled={disabled}>
          <span className={cn(narrow && 'truncate')}>{modelLabel(catalogs, provider, value.model)}</span>
          <span className={cn('text-muted-foreground/70', narrow && 'hidden @sm:inline')}>{effortLabel(value.effort)}</span>
          {value.fast && <span className={cn('text-muted-foreground/70', narrow && 'hidden @sm:inline')}>Fast</span>}
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 gap-0 p-0">
        <Command>
          <CommandInput placeholder={`Search ${name} models`} />
          <CommandList>
            <CommandEmpty>No models found.</CommandEmpty>
            {loadout.length > 0 && (
              <CommandGroup heading="Loadout">
                {loadout.map((m) => (
                  <CommandItem
                    key={`loadout:${m.model}:${m.effort}`}
                    value={`loadout:${m.model}:${m.effort}`}
                    keywords={[modelLabel(catalogs, provider, m.model), effortLabel(m.effort)]}
                    data-checked={m.model === value.model && m.effort === value.effort}
                    onSelect={() => pick(m.model, m.effort)}
                  >
                    {modelLabel(catalogs, provider, m.model)}
                    <span className="text-muted-foreground">{effortLabel(m.effort)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup heading={heading}>
              {choices.map((c) => {
                const selected = c.id === value.model
                return (
                  <CommandItem key={c.id} value={c.id} keywords={[c.label]} data-checked={selected} onSelect={() => pick(c.id)}>
                    {c.label}
                    {selected && <span className="text-muted-foreground">{effortLabel(value.effort)}</span>}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
          <CommandSeparator />
        </Command>
        <div className="flex flex-col p-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="justify-between font-normal">
                Effort
                <span className="flex items-center gap-1 text-muted-foreground">
                  {effortLabel(value.effort)}
                  <ChevronRightIcon />
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="right" align="start" className="w-40">
              <DropdownMenuRadioGroup value={value.effort} onValueChange={(effort) => onChange({ effort })}>
                {efforts.map((e) => (
                  <DropdownMenuRadioItem key={e} value={e}>
                    {effortLabel(e)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {fast && (
            <div className="flex h-8 items-center justify-between px-2.5" title={`${name} fast mode: faster output from the same model.`}>
              <Label htmlFor="model-fast" className="font-normal">
                Fast
              </Label>
              <Switch id="model-fast" size="sm" checked={value.fast} onCheckedChange={(on) => onChange({ fast: on })} />
            </div>
          )}
        </div>
        {onEditDefaults && (
          <Separator />
        )}
        {onEditDefaults && (
          <div className="p-1">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => {
                setOpen(false)
                onEditDefaults()
              }}
            >
              <SettingsIcon data-icon="inline-start" />
              Edit defaults
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
