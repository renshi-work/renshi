import type { AppLinks } from '@/lib/app-links'

/** The installed apps as the links of a session's chats see them: which apps open a link, the first one on a plain click. */
export function useAppLinks(_sessionId: string): AppLinks | null {
  return null
}
