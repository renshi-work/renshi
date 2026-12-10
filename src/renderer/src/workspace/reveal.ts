import type { SessionData } from '../../../shared/core/sessions'
import { attachableReveal } from '@/attachables'
import type { RevealTarget } from '@/attachables/kind'

/**
 * Where a clicked chat attachment shows: its tab, and the item to select there (`undefined`: none). An agent artifact
 * by its id, else an Attachable of the session by its kind (`RendererKind.reveal`); null when the id is unknown.
 */
export function revealTarget(request: { id: string; file?: string }, data: SessionData): RevealTarget | null {
  if ((data.agentArtifacts ?? []).some((a) => a.id === request.id)) return { tab: 'artifacts', item: { id: request.id, file: request.file } }
  const target = data.artifacts.find((a) => a.id === request.id)
  return target ? attachableReveal(target, data) : null
}
