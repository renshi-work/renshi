import { useState, type DragEvent } from 'react'
import { connectionModel } from '../shared'
import { LOADOUT_SIZE, agentDefaults } from '../shared'
import type { LoadoutModel } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { useProviders } from './use-providers'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { useCatalogs } from './use-catalogs'
import { effortLabel, modelCapabilities, modelLabel, providerName, providerUsable } from '../shared'
import { MODEL_DRAG_TYPE, type ModelDrag } from './pickers'
import { cn } from '@/lib/utils'

/**
 * The loadout: LOADOUT_SIZE slots of models the model pickers offer first, the first being the
 * default for new sessions. Models are dropped in from AgentModelColumns or moved between
 * slots; a slot's menu sets its effort, makes it the default or removes it.
 */
export function ModelLoadout() {
  const settings = useSettings()
  const providers = useProviders()
  const catalogs = useCatalogs()
  const { loadout } = settings
  const [over, setOver] = useState<number | null>(null)

  const save = (next: LoadoutModel[]) => saveSettings({ type: 'loadout', loadout: next.slice(0, LOADOUT_SIZE) })

  /** Puts the dragged model at `index`: moved from its slot, or added (replacing that slot when full). */
  const place = (index: number, drag: ModelDrag) => {
    const same = (m: LoadoutModel) => m.provider === drag.provider && m.model === drag.model
    const existing = loadout.find(same)
    const entry = existing ?? { provider: drag.provider, model: drag.model, effort: agentDefaults(settings.agents, drag.provider).effort, fast: false }
    if (!existing && loadout.length === LOADOUT_SIZE) return save(loadout.map((m, i) => (i === index ? entry : m)))
    const next = loadout.filter((m) => !same(m))
    next.splice(Math.min(index, next.length), 0, entry)
    save(next)
  }

  const dropProps = (index: number) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(MODEL_DRAG_TYPE)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setOver(index)
    },
    onDragLeave: () => setOver((o) => (o === index ? null : o)),
    onDrop: (e: DragEvent) => {
      setOver(null)
      const data = e.dataTransfer.getData(MODEL_DRAG_TYPE)
      if (!data) return
      e.preventDefault()
      place(index, JSON.parse(data) as ModelDrag)
    }
  })

  return (
    <div className="grid grid-cols-5 divide-x overflow-hidden rounded-lg border">
      {Array.from({ length: LOADOUT_SIZE }, (_, i) => {
        const m = loadout[i]
        if (!m) {
          return (
            <div
              key={i}
              {...dropProps(loadout.length)}
              className={cn('flex h-28 items-center justify-center p-3 text-center text-xs text-muted-foreground', over === loadout.length && 'bg-accent')}
            >
              {i === loadout.length ? 'Drop a model here' : ''}
            </div>
          )
        }
        const usable = !providers.length || providerUsable(providers, m.provider)
        // A model the agent's connection does not offer (an OpenAI model while Codex runs on Ollama).
        const offered = connectionModel(settings.connections, m.provider, m.model) === m.model
        const note = !usable ? 'Not connected' : !offered ? 'Unavailable' : effortLabel(m.effort)
        return (
          <DropdownMenu key={`${m.provider}:${m.model}`}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(MODEL_DRAG_TYPE, JSON.stringify({ provider: m.provider, model: m.model, from: i } satisfies ModelDrag))
                  e.dataTransfer.effectAllowed = 'move'
                }}
                {...dropProps(i)}
                className={cn(
                  'flex h-28 min-w-0 flex-col justify-between p-3 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50',
                  over === i && 'bg-accent'
                )}
              >
                <span className="flex h-5 justify-end">{i === 0 && <Badge variant="outline">Default</Badge>}</span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-xs text-muted-foreground">{providerName(m.provider)}</span>
                  <span className={cn('truncate text-sm font-medium', (!usable || !offered) && 'text-muted-foreground')}>{modelLabel(catalogs, m.provider, m.model)}</span>
                  <span
                    className="truncate text-xs text-muted-foreground"
                    title={offered ? undefined : `${providerName(m.provider)}'s connection does not offer this model (Settings → Agents)`}
                  >
                    {note}
                  </span>
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              <DropdownMenuLabel>Effort</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={m.effort}
                onValueChange={(effort) => save(loadout.map((x, j) => (j === i ? { ...x, effort } : x)))}
              >
                {modelCapabilities(catalogs, m.provider, m.model).efforts.map((e) => (
                  <DropdownMenuRadioItem key={e} value={e}>
                    {effortLabel(e)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              {i > 0 && <DropdownMenuItem onSelect={() => save([m, ...loadout.filter((_, j) => j !== i)])}>Make default</DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" onSelect={() => save(loadout.filter((_, j) => j !== i))}>
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )
      })}
    </div>
  )
}
