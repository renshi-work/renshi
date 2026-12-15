import { toast } from 'sonner'
import type { PermissionMode, ProviderId } from '../../../shared/core/agents'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { agentSwitch, droppedOptions, fitOptions, modelCapabilities, type AgentCatalogs, type AgentSettings, type LoadoutModel, type ModelValue } from '../shared'

/**
 * Picking a model or an agent: the other options are fitted to it, as main does (`Chat.configure`), and what it cannot
 * keep is told once, by a toast. `permission` is the mode the user chose (`ChatMeta.chosenPermission`), not the fitted one.
 */

/** A picked model with the options it runs with. `slot`: the loadout's, which brings its own effort and Fast. */
export function pickModel(
  catalogs: AgentCatalogs,
  value: ModelValue,
  permission: PermissionMode,
  model: string,
  slot?: Pick<LoadoutModel, 'effort' | 'fast'>
): { patch: Pick<ModelValue, 'model' | 'effort' | 'fast'>; dropped: string | undefined } {
  // What the picker showed: an option its model never had is not lost.
  const before = fitOptions(catalogs, value)
  const { effort, fast } = fitOptions(catalogs, { ...before, ...slot, model })
  const has = modelCapabilities(catalogs, value.provider, model)
  // A slot's own effort and Fast are what was picked: only what the model has none of is lost.
  const kept = slot ? { ...before, ...(has.efforts.length && { effort }), ...(has.fast && { fast }) } : before
  return {
    // A model without levels keeps the effort for the next one.
    patch: { model, effort: has.efforts.length ? effort : before.effort, fast },
    dropped: droppedOptions(catalogs, { ...kept, permission }, { provider: value.provider, model })
  }
}

/** A picked agent, on its own default model and options. */
export function pickAgent(
  catalogs: AgentCatalogs,
  settings: Pick<AgentSettings, 'agents' | 'connections'>,
  value: ModelValue,
  permission: PermissionMode,
  provider: ProviderId
): { value: ModelValue; dropped: string | undefined } {
  const next = agentSwitch(settings, provider, catalogs)
  return { value: next, dropped: droppedOptions(catalogs, { ...fitOptions(catalogs, value), permission }, next) }
}

let shown: string | number | undefined

/** Says what a pick could not keep. The last pick's toast goes away: it is about a model no longer picked. */
export function tellDropped(dropped: string | undefined): void {
  if (shown !== undefined) toast.dismiss(shown)
  shown = dropped === undefined ? undefined : toast(dropped, { toasterId: RENSHI_TOASTER, action: { label: 'Dismiss', onClick: () => {} } })
}
