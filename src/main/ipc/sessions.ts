import type { SessionsCalls } from '../../shared/contracts/sessions'
import type { CreateSessionOptions, SessionData, SessionMeta, SessionPlaceChange } from '../../shared/core/sessions'
import type { MessagePart } from '../../shared/core/transcript'
import type { Handlers } from '../../shared/ipc-contract'

/** One open session, as the `sessions` handlers use it (`Session`). */
export interface SessionHandle {
  readonly meta: SessionMeta
  rename(title: string): void
  setUnread(unread: boolean): void
  setSettled(settled: boolean): void
}

/** The session manager, as the `sessions` handlers use it (`SessionManager`). */
export interface SessionsManager {
  list(): SessionMeta[]
  create(opts: CreateSessionOptions): Promise<SessionMeta>
  quickStart(opts: CreateSessionOptions): Promise<{ meta: SessionMeta; created: boolean }>
  reconfigure(id: string, change: SessionPlaceChange): Promise<SessionMeta>
  readonly drafts: {
    create(opts: CreateSessionOptions): Promise<SessionMeta>
    move(id: string, project: string): Promise<SessionMeta>
    returned(): Promise<{ meta: SessionMeta; parts: MessagePart[] }[]>
    discard(id: string): void
  }
  get(id: string): SessionData | null
  delete(id: string): Promise<void>
  /** An open session; throws when it is not. */
  session(id: string): SessionHandle
  activate(id: string | null): void
  respondPermission(requestId: string, decision: 'allow' | 'always' | 'deny'): void
  answerQuestions(requestId: string, answers: string[][] | null): void
}

/** What the `sessions` handlers need from the app. */
export interface SessionsHandlersDeps {
  /** The session manager; throws while the window is closed. */
  manager(): SessionsManager
  /** Opens a folder in the file manager; resolves with an error message, empty when it worked (Electron's `shell.openPath`). */
  openPath(path: string): Promise<string>
  /** The agent a session starts on when its options name none. */
  defaultProvider(): string
  /** A profile id as telemetry may carry it ('none', a starter's id or 'custom'). */
  telemetryProfile(id: string | undefined): string
  track(event: string, properties?: Record<string, string | number | boolean | undefined>): void
}

/** Main's side of `window.api.sessions`. */
export function sessionsHandlers(deps: SessionsHandlersDeps): Handlers<SessionsCalls> {
  const m = () => deps.manager()
  const created = (opts: CreateSessionOptions) => ({
    agent: opts.provider ?? deps.defaultProvider(),
    model: opts.model,
    profile: deps.telemetryProfile(opts.profile)
  })
  return {
    list: () => m().list(),
    create(opts) {
      deps.track('session_created', created(opts))
      return m().create(opts)
    },
    // "Edit with the agent": the project's blank session, else a new one with no message (`blank` tells those apart from the dialog's).
    async quickStart(opts) {
      const { meta, created: isNew } = await m().quickStart(opts)
      if (isNew) deps.track('session_created', { ...created(opts), blank: true })
      return meta
    },
    reconfigure: (id, change) => m().reconfigure(id, change),
    draft: (opts) => m().drafts.create(opts),
    moveDraft: (id, project) => m().drafts.move(id, project),
    drafts: () => m().drafts.returned(),
    discardDraft: (id) => m().drafts.discard(id),
    get: (id) => m().get(id),
    delete: (id) => m().delete(id),
    rename: (id, title) => m().session(id).rename(title),
    setUnread: (id, unread) => m().session(id).setUnread(unread),
    setSettled: (id, settled) => m().session(id).setSettled(settled),
    async reveal(id) {
      const error = await deps.openPath(m().session(id).meta.cwd)
      if (error) throw new Error(error)
    },
    activate: (id) => m().activate(id),
    respondPermission: (requestId, decision) => m().respondPermission(requestId, decision),
    answerQuestions: (requestId, answers) => m().answerQuestions(requestId, answers)
  }
}
