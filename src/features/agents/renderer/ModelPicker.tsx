import { useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon, SettingsIcon } from 'lucide-react'
import type { PermissionMode } from '../../../shared/core/agents'
import { cn } from '@/lib/utils'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@renshi/design/components/command'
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
import { useSettings } from '@/hooks/use-settings'
import {
  catalogModel,
  connectionModel,
  connectionModels,
  effortLabel,
  fitOptions,
  modelCapabilities,
  modelChoices,
  modelLabel,
  modelUnlisted,
  providerName,
  providerUsable,
  resolvedDefaults,
  type LoadoutModel,
  type ModelValue
} from '../shared'
import { CatalogNote, CatalogSpinner } from './CatalogNote'
import { pickModel } from './pick-options'
import { FAST_HINTS, optionsLabel } from './pickers'
import { refreshCatalog, useCatalogs } from './use-catalogs'
import { chosenWorkspace, refreshWorkspaces, useCodexWorkspaces } from './use-codex-workspaces'
import { useProviders } from './use-providers'

/**
 * Model, effort and Fast in one popover: "Opus 5.5 Medium ⌄". Always names the model and what it runs with, never
 * "default", and only what that model has: no effort without levels, no Fast where there is none. Only lists the models
 * of the agent in use (`AgentPicker` picks the agent), the loadout's ones of this agent first. A picked model comes with
 * options fitted to it, and `dropped` says what it could not keep: the caller tells it (`tellDropped`) once it is applied.
 */
export function ModelPicker({
  value,
  permission,
  onChange,
  disabled,
  onEditDefaults,
  narrow
}: {
  value: ModelValue
  /** The permission mode the user chose: a model may not have Auto. */
  permission: PermissionMode
  onChange: (patch: Partial<Pick<ModelValue, 'model' | 'effort' | 'fast'>>, dropped?: string) => void
  disabled?: boolean
  onEditDefaults?: () => void
  /** Inside a narrow `@container` (the message box): effort and Fast drop from the button, the model's name is cut when the row is full. */
  narrow?: boolean
}) {
  const [open, setOpen] = useState(false)
  const providers = useProviders()
  const settings = useSettings()
  const catalogs = useCatalogs()
  const { provider } = value
  const catalog = catalogs[provider]
  // The connection runs models of its own (a gateway's, Ollama's): the agent's list, and how reading it goes, is not shown.
  const listed = connectionModels(settings.connections, provider).catalog
  const choices = modelChoices(
    catalogs,
    settings.connections,
    [
      // The agent's default, even one typed in settings.json outside the lists.
      { provider, id: resolvedDefaults(settings, provider, catalogs).model },
      { provider, id: value.model }
    ],
    provider
  )
  // The row of the model in use, which a chat may know by one of its other names.
  const current = choices.some((c) => c.id === value.model) ? value.model : catalogModel(catalogs, provider, value.model)?.id
  const { efforts, fast: hasFast } = modelCapabilities(catalogs, provider, value.model)
  const { effort, fast } = fitOptions(catalogs, value)
  const level = efforts.length > 0 ? effortLabel(effort) : undefined
  const name = providerName(provider)
  // The workspace whose models these are, when the account has several.
  const workspace = chosenWorkspace(provider, useCodexWorkspaces())
  const heading = !providerUsable(providers, provider) && providers.length ? `${name} · not connected` : workspace ? `${name} · ${workspace}` : name
  // This agent's loadout models (Settings → Default models) its connection still offers, first.
  const loadout = settings.loadout.filter(
    (m) => m.provider === provider && connectionModel(settings.connections, provider, m.model) === m.model
  )
  const pick = (model: string, slot?: LoadoutModel) => {
    const { patch, dropped } = pickModel(catalogs, value, permission, model, slot)
    onChange(patch, dropped)
    setOpen(false)
  }
  const option = cn('text-muted-foreground/70', narrow && 'hidden @sm:inline')

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) return
        refreshCatalog(provider)
        refreshWorkspaces(provider)
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="quiet" size="xs" className={cn(narrow && 'min-w-0 shrink')} disabled={disabled}>
          <span className={cn(narrow && 'min-w-0 truncate')}>{modelLabel(catalogs, provider, value.model)}</span>
          {level && <span className={option}>{level}</span>}
          {fast && <span className={option}>Fast</span>}
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72" padding="none">
        <Command>
          <CommandInput placeholder={`Search ${name} models`} />
          <CommandList>
            <CommandEmpty>No models found.</CommandEmpty>
            {loadout.length > 0 && (
              <CommandGroup heading="Loadout">
                {loadout.map((m) => {
                  const label = modelLabel(catalogs, provider, m.model)
                  const options = optionsLabel(catalogs, m)
                  return (
                    <CommandItem
                      key={m.model}
                      value={`loadout:${m.model}`}
                      keywords={[label, options]}
                      data-checked={m.model === value.model && options === optionsLabel(catalogs, value)}
                      onSelect={() => pick(m.model, m)}
                    >
                      <span className="truncate">{label}</span>
                      <span className="max-w-32 shrink-0 truncate text-muted-foreground">{options}</span>
                      {listed && modelUnlisted(catalogs, provider, m.model) && <Unlisted />}
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            )}
            <CommandGroup
              heading={
                <span className="flex items-center gap-2">
                  <span className="min-w-0 truncate">{heading}</span>
                  {listed && <CatalogSpinner provider={provider} catalog={catalog} />}
                </span>
              }
            >
              {choices.map((c) => {
                const selected = c.id === current
                return (
                  <CommandItem key={c.id} value={c.id} keywords={[c.label]} data-checked={selected} onSelect={() => pick(c.id)}>
                    <span className="truncate">{c.label}</span>
                    {selected && level && <span className="max-w-24 shrink-0 truncate text-muted-foreground">{level}</span>}
                    {c.isNew && <Badge variant="secondary">New</Badge>}
                    {c.unlisted && <Unlisted />}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
          {listed && <CatalogNote provider={provider} catalog={catalog} className="py-1 pr-1 pl-3" />}
        </Command>
        {(level || hasFast) && (
          <>
            <Separator />
            <div className="flex flex-col p-1">
              {level && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="justify-between">
                      <span className="font-normal">Effort</span>
                      <span className="flex min-w-0 items-center gap-1 font-normal text-muted-foreground">
                        <span className="truncate">{level}</span>
                        <ChevronRightIcon />
                      </span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent side="right" align="start" className="w-40">
                    <DropdownMenuRadioGroup value={effort} onValueChange={(next) => onChange({ effort: next })}>
                      {efforts.map((e) => (
                        <DropdownMenuRadioItem key={e} value={e}>
                          <span className="truncate">{effortLabel(e)}</span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {hasFast && (
                <div className="flex min-h-8 items-center justify-between px-2.5 py-1" title={`${name} Fast: faster output from the same model.`}>
                  <Label htmlFor="model-fast" className="flex-col items-start gap-1">
                    <span className="font-normal">Fast</span>
                    {FAST_HINTS[provider] && <span className="text-xs text-muted-foreground">{FAST_HINTS[provider]}</span>}
                  </Label>
                  <Switch id="model-fast" size="sm" checked={fast} onCheckedChange={(on) => onChange({ fast: on })} />
                </div>
              )}
            </div>
          </>
        )}
        {onEditDefaults && (
          <Separator />
        )}
        {onEditDefaults && (
          <div className="p-1">
            <Button
              variant="quiet"
              size="sm"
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

/** The agent does not offer this model any more; a chat or the defaults still have it. */
function Unlisted() {
  return <span className="shrink-0 text-xs text-muted-foreground">No longer listed</span>
}
