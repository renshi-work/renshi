import { activeChat, chatTargetName } from '../../../shared/chats'
import type { ChatId } from '../../../shared/core/ids'
import type { Project } from '../../../shared/core/projects'
import type { ChatMeta, SessionMeta } from '../../../shared/core/sessions'
import { useProjects } from '@/hooks/use-projects'
import { chatLook } from '@/lib/session-card'
import { placeName } from '@/lib/sessions'
import { useOpenMeta, useSessionList } from '@/store/sessions/hooks'

const MAX = 12

/** A chat's state as its dot shows it in an app (`AttachToChatButton`): at work, waiting on the user, stopped, done (not seen yet), at rest. */
export type ChatProgress = 'running' | 'waiting' | 'error' | 'done' | 'idle'

/** A chat in progress an app's item can go to. */
export interface AttachableChat {
  id: ChatId
  /** The session's title; "Session › Chat" when it has several open chats. */
  name: string
  session: string
  /** Its project's name ("No project" there). */
  project: string
  status: ChatProgress
  /** The chat on screen: an attach with no chat named goes there. */
  onScreen: boolean
  /** It is the new session page's (a draft's): its item goes in the unsent message, and no other "New session" is offered. */
  draft?: true
}

const PROGRESS = {
  working: 'running',
  waiting: 'waiting',
  question: 'waiting',
  paused: 'waiting',
  error: 'error',
  finished: 'done',
  none: 'idle'
} as const satisfies Record<ReturnType<typeof chatLook>, ChatProgress>

/**
 * The open chats of the sessions in progress (settled ones left out, but for the chat on screen), the one on screen first, then the latest sessions
 * first, at most 12: "Guest checkout › Reproduce the bug" with several in a session. `page`: the new session page on
 * screen (in no list of sessions), its chat first.
 */
export function attachableChats(
  sessions: SessionMeta[],
  projects: Pick<Project, 'path' | 'name'>[],
  onScreen: ChatId | null = null,
  page?: SessionMeta
): AttachableChat[] {
  const chat = (s: SessionMeta, c: ChatMeta): AttachableChat => ({
    id: c.id,
    name: chatTargetName(s, c),
    session: s.id,
    project: placeName(s.project, projects),
    status: PROGRESS[chatLook(c)],
    onScreen: c.id === onScreen,
    ...(s.draft && { draft: true })
  })
  const all = [...sessions]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .flatMap((s) => s.chats.filter((c) => !c.closedAt && (!s.settledAt || c.id === onScreen)).map((c) => chat(s, c)))
  const first = page?.draft ? [chat(page, activeChat(page))] : []
  return [...first, ...all.filter((c) => c.onScreen), ...all.filter((c) => !c.onScreen)].slice(0, MAX)
}

/**
 * `attachableChats` of Renshi's sessions now; `onScreen`: the chat on screen, if any, which may be the new session
 * page's (App leaves it out while its message is being sent).
 */
export function useAttachableChats(onScreen: ChatId | null = null): AttachableChat[] {
  const open = useOpenMeta()
  const page = open?.draft && open.activeChat === onScreen ? open : undefined
  return attachableChats(useSessionList(), useProjects(), onScreen, page)
}
