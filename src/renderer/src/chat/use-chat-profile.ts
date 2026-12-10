import { chatProfile } from '../../../shared/profiles'
import type { AgentProfile } from '../../../shared/core/profiles'
import type { ChatMeta } from '../../../shared/core/sessions'
import { useSettings } from '@/hooks/use-settings'

/** The profile a chat runs with: its frozen copy once started, else as settings define it now (a deleted one: the default). */
export function useChatProfile(chat: Pick<ChatMeta, 'profile' | 'profileSnapshot'> | undefined): AgentProfile {
  const settings = useSettings()
  return chatProfile(settings, chat ?? {})
}
