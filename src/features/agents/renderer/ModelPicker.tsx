import { useState } from 'react'
import { ChevronDownIcon, ChevronRightIcon, SettingsIcon, TriangleAlertIcon } from 'lucide-react'
import type { PermissionMode } from '../../../shared/core/agents'
import { cn } from '@/lib/utils'
import { CutText } from '@/components/CutText'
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
import { Spinner } from '@renshi/design/components/spinner'
import { Switch } from '@renshi/design/components/switch'
import { useSettings } from '@/hooks/use-settings'
import {
  catalogModel,
  connectionModel,
  connectionModels,
  effortName,
  fastOption,
  fitOptions,
  modelCapabilities,
  modelChoices,
  modelLabel,
  modelUnlisted,
  MODELS_FROM_CHATS,
  providerName,
  providerUsable,
  resolvedDefaults,
  type AgentCatalog,
  type LoadoutModel,
  type ModelValue
} from '../shared'
import { CatalogError, CatalogLoading, CatalogSpinner } from './CatalogState'
import { pickModel } from './pick-options'
import { effortOptions, optionsLabel } from './pickers'
import { refreshCatalog, useCatalogs } from './use-catalogs'
import { chosenWorkspace, refreshWorkspaces, useCodexWorkspaces } from './use-codex-workspaces'
import { useProviders } from './use-providers'

/** Where the agent's list stands, as the picker shows it: an agent on its connection's own list is always read. */
const listState = (catalog: AgentCatalog, listed: boolean): AgentCatalog['state'] => (listed ? catalog.state : 'live')

/**
 * Model, effort and Fast in one popover: "Opus 5.5 Medium ⌄", in the words of the agent's CLI: each model's name and
 * what it says of it, its effort levels and Fast as it names them, only what that model has. Only lists the models
 * the agent answered in this run (DeepSeek's: its last list until a chat tells; `AgentPicker` picks the agent), the
 * loadout's ones of this agent first; while it is read, a loading line; when it could not say, its words with "Try again" and "Configure ‹agent›" (`onConfigure`). A
 * picked model comes with options fitted to it, and `dropped` says what it could not keep: the caller tells it
 * (`tellDropped`) once it is applied.
 */
export function ModelPicker({
  value,
  permission,
  onChange,
  disabled,
  onEditDefaults,
  onConfigure,
  narrow
}: {
  value: ModelValue
  /** The permission mode the user chose: a model may not have Auto. */
  permission: PermissionMode
  onChange: (patch: Partial<Pick<ModelValue, 'model' | 'effort' | 'fast'>>, dropped?: string) => void
  disabled?: boolean
  onEditDefaults?: () => void
  /** Opens the agent's tab in Settings → Agents; without it (no Settings to go to) the error has "Try again" only. */
  onConfigure?: () => void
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
  const state = listState(catalog, listed)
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
  const levels = effortOptions(catalogs, provider, value.model)
  const level = value.model && efforts.length > 0 ? effortName(catalogs, provider, value.model, effort) : undefined
  const speed = fastOption(catalogs, provider, value.model)
  const described = levels.some((l) => l.description)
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
  const failed = state === 'failed'
  // Options only for a model whose list was read.
  const options = state === 'live' && !!value.model && (!!level || hasFast)
  // No model set: DeepSeek runs its own default (`adoptModel`); the others wait for one from their list.
  const ownDefault = MODELS_FROM_CHATS[provider] && state === 'live'
  const label = !value.model ? (failed ? 'No model' : ownDefault ? 'Default' : 'Loading models…') : modelLabel(catalogs, provider, value.model)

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
        <Button
          variant="quiet"
          size="xs"
          className={cn(narrow && 'min-w-0 shrink')}
          disabled={disabled}
          aria-label={!value.model && !ownDefault ? `Model: ${failed ? 'could not be read' : 'loading'}` : undefined}
        >
          {failed && <TriangleAlertIcon data-icon="inline-start" className="text-destructive" />}
          {!value.model && !failed && !ownDefault && <Spinner data-icon="inline-start" className="size-3" />}
          <span className={cn(narrow && 'min-w-0 truncate')}>{label}</span>
          {value.model && level && <span className={option}>{level}</span>}
          {value.model && fast && hasFast && <span className={option}>{speed.name}</span>}
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80" padding="none">
        {state === 'live' ? (
          <Command>
            <CommandInput autoFocus placeholder={`Search ${name} models`} />
            <CommandList className="max-h-96">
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
                        <CutText text={label} lines={2} />
                        <CutText text={options} lines={2} className="max-w-32 shrink-0 text-muted-foreground" />
                        {listed && modelUnlisted(catalogs, provider, m.model) && <Unlisted />}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              )}
              {/* A list with nothing yet (DeepSeek before its first chat): no heading over nothing. */}
              {choices.length > 0 && (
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
                    const description = catalogModel(catalogs, provider, c.id)?.description
                    return (
                      <CommandItem
                        key={c.id}
                        value={c.id}
                        keywords={[c.label, ...(description ? [description] : [])]}
                        data-checked={selected}
                        onSelect={() => pick(c.id)}
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex min-w-0 items-center gap-2">
                            <CutText text={c.label} lines={2} className="text-sm" />
                            {selected && level && <span className="max-w-24 shrink-0 truncate text-muted-foreground">{level}</span>}
                            {c.isNew && <Badge variant="secondary">New</Badge>}
                            {c.unlisted && <Unlisted />}
                          </span>
                          {description && <CutText text={description} lines={3} className="text-xs text-muted-foreground" />}
                        </span>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        ) : (
          <div className="flex flex-col gap-1 p-1">
            <span className="truncate px-2 py-1.5 text-xs font-medium text-muted-foreground">{heading}</span>
            {failed ? (
              <CatalogError
                provider={provider}
                catalog={catalog}
                onConfigure={
                  onConfigure &&
                  (() => {
                    setOpen(false)
                    onConfigure()
                  })
                }
                focus
                className="px-2 pb-2"
              />
            ) : (
              <CatalogLoading className="px-2 pb-2" />
            )}
          </div>
        )}
        {options && (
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
                  <DropdownMenuContent side="right" align="start" className={described ? 'w-64' : 'w-40'}>
                    <DropdownMenuRadioGroup value={effort} onValueChange={(next) => onChange({ effort: next })}>
                      {levels.map((l) => (
                        <DropdownMenuRadioItem key={l.id} value={l.id}>
                          <span className="flex min-w-0 flex-col gap-0.5">
                            <CutText text={l.name ?? l.id} lines={2} />
                            {l.description && <CutText text={l.description} lines={3} className="text-xs text-muted-foreground" />}
                          </span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {hasFast && (
                <div className="flex min-h-8 items-center justify-between gap-2 px-2.5 py-1">
                  <Label htmlFor="model-fast" className="min-w-0 flex-col items-start gap-0.5">
                    <span className="font-normal">{speed.name}</span>
                    {speed.description && <span className="text-xs text-muted-foreground">{speed.description}</span>}
                  </Label>
                  <Switch id="model-fast" size="sm" checked={fast} onCheckedChange={(on) => onChange({ fast: on })} />
                </div>
              )}
            </div>
          </>
        )}
        {onEditDefaults && <Separator />}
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
