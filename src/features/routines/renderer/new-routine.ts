import { agentCatalogs, useProviders } from '../../agents/renderer'
import { startingModel, type ProviderStatus } from '../../agents/shared'
import { skillCommand } from '../../skills/renderer'
import { useSettings } from '@/hooks/use-settings'
import { routinesHost } from './host'

/** The built-in skill that makes a routine with the user. */
const CREATE_ROUTINE_SKILL = 'create-routine'

/** "/renshi:create-routine ", the way the agent a new session starts on calls a skill. */
export const newRoutineText = (settings: ReturnType<typeof useSettings>, providers: ProviderStatus[]): string =>
  skillCommand(startingModel(settings, providers, agentCatalogs()).provider, CREATE_ROUTINE_SKILL)

/** The screen's +: a routine is made by asking for it, so New session opens with the skill in its box. */
export function useNewRoutine(): () => void {
  const settings = useSettings()
  const providers = useProviders()
  return () => routinesHost().newSession(newRoutineText(settings, providers))
}
