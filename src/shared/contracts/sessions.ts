import type { CreateSessionOptions, SessionData, SessionMeta, SessionPlaceChange } from '../core/sessions'
import { defineContract } from '../ipc-contract'

/** The sessions: list, create, open, rename, settle, delete, and the agents' prompts answered: `window.api.sessions`. */
export interface SessionsCalls {
  list(): Promise<SessionMeta[]>
  create(opts: CreateSessionOptions): Promise<SessionMeta>
  /** ⌘N: the project's blank session if it has one (`sessionBlank`), else a new one with no message. */
  quickStart(opts: CreateSessionOptions): Promise<SessionMeta>
  /**
   * Another environment or folder for a blank session: in place when the folder and base branch stay, else the
   * session is made again and the blank one deleted (the meta returned then has a new id).
   */
  reconfigure(id: string, change: SessionPlaceChange): Promise<SessionMeta>
  get(id: string): Promise<SessionData | null>
  delete(id: string): Promise<void>
  rename(id: string, title: string): Promise<void>
  /** Marks the session read (every chat) or unread (its active chat). */
  setUnread(id: string, unread: boolean): Promise<void>
  /**
   * Settles the session (the sidebar's Settled group; nothing is removed) or brings it back. Refused while an agent of
   * it works or waits for the user. Sending a message brings it back too.
   */
  setSettled(id: string, settled: boolean): Promise<void>
  /** Opens the session's working folder (its worktree) in the OS file manager. */
  reveal(id: string): Promise<void>
  /** The session on screen (null: none); its browsers can show. */
  activate(id: string | null): Promise<void>
  /** Answers a chat's permission request, found by its id. */
  respondPermission(requestId: string, decision: 'allow' | 'always' | 'deny'): Promise<void>
  /** Answers the agent's questions: one list of labels (or typed text) per question, in order; null = skipped. */
  answerQuestions(requestId: string, answers: string[][] | null): Promise<void>
}

export interface SessionsEvents {
  /** A session was created or changed (title, chats, status…). */
  meta: { meta: SessionMeta }
  deleted: { sessionId: string }
}

export const sessionsContract = defineContract<SessionsCalls, SessionsEvents>('sessions', {
  calls: {
    list: 'invoke',
    create: 'invoke',
    quickStart: 'invoke',
    reconfigure: 'invoke',
    get: 'invoke',
    delete: 'invoke',
    rename: 'invoke',
    setUnread: 'invoke',
    setSettled: 'invoke',
    reveal: 'invoke',
    activate: 'invoke',
    respondPermission: 'invoke',
    answerQuestions: 'invoke'
  },
  events: { meta: true, deleted: true }
})
