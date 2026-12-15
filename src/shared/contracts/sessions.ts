import type { CreateSessionOptions, SessionData, SessionMeta, SessionPlaceChange } from '../core/sessions'
import type { MessagePart } from '../core/transcript'
import { defineContract } from '../ipc-contract'

/** The sessions: list, create, open, rename, settle, delete, and the agents' prompts answered: `window.api.sessions`. */
export interface SessionsCalls {
  list(): Promise<SessionMeta[]>
  create(opts: CreateSessionOptions): Promise<SessionMeta>
  /** "Edit with the agent": the project's blank session if it has one (`sessionBlank`), else a new one with no message. */
  quickStart(opts: CreateSessionOptions): Promise<SessionMeta>
  /**
   * Another environment or folder for a blank session: in place when the folder and base branch stay, else the
   * session is made again and the blank one deleted (the meta returned then has a new id). A draft only keeps the choice.
   */
  reconfigure(id: string, change: SessionPlaceChange): Promise<SessionMeta>
  /** The session a first message is written for (`SessionMeta.draft`): nothing is created until it is sent. */
  draft(opts: CreateSessionOptions): Promise<SessionMeta>
  /** The same draft in another project, on that project's environment and folder defaults. */
  moveDraft(id: string, project: string): Promise<SessionMeta>
  /**
   * The drafts whose message was sent and came back while no window could show it: the app stopped during the creation,
   * or the window was reloaded. `parts`: that message, its attachments in the draft.
   */
  drafts(): Promise<{ meta: SessionMeta; parts: MessagePart[] }[]>
  /** Drops a draft and its staged files; nothing while its session is being created. */
  discardDraft(id: string): Promise<void>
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
    draft: 'invoke',
    moveDraft: 'invoke',
    drafts: 'invoke',
    discardDraft: 'invoke',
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
