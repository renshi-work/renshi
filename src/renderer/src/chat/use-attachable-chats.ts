import type { ChatId } from '../../../shared/core/ids'
import { useSessionList } from '@/store/sessions/hooks'

const MAX = 12

/** The open chats an app's item can go to, the latest sessions first: "Guest checkout › Reproduce the bug" with several in a session. */
export function useAttachableChats(): { id: ChatId; name: string }[] {
  const sessions = useSessionList()
  return [...sessions]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .flatMap((s) => {
      const open = s.chats.filter((c) => !c.closedAt)
      return open.map((c) => ({ id: c.id, name: open.length > 1 ? `${s.title} › ${c.name}` : s.title }))
    })
    .slice(0, MAX)
}
