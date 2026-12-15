import { rmSync } from 'node:fs'
import { findEnvironment } from '../../shared/core/environments'
import type { ChatId } from '../../shared/core/ids'
import type { CreateSessionOptions, SessionMeta, SessionPlaceChange } from '../../shared/core/sessions'
import type { Chat } from '../chats/chat'
import { worktreeBase } from '../platform/git'
import { prepareBase } from '../projects/worktrees'
import { getSettings } from '../settings'
import { newSessionMeta, resolvePlace, type ResolvedPlace } from './place'
import type { Session } from './session'
import { draftFilesDir, draftsDir, type StoredSession } from './store'

/** What the drafts need from the manager. */
export interface DraftsHost {
  /** A session over this data, not in the manager's list. */
  build(data: StoredSession): Session
  /** Its chat can be reached by its id alone. */
  register(chat: Chat): void
  unregister(chatId: ChatId): void
  metaChanged(meta: SessionMeta): void
  /** A draft went with its project: the window leaves it. */
  deleted(sessionId: string): void
}

/**
 * The sessions whose first message is not sent yet (GLOSSARY.md, Draft session): real `Session`s in memory only, apart
 * from `SessionManager`'s. No branch, no copy, no saved file, nothing in the project; what is attached meanwhile is
 * staged in the app's data folder (`draftFilesDir`).
 */
export class SessionDrafts {
  private drafts = new Map<string, Session>()

  constructor(private host: DraftsHost) {
    // What the last run left: nothing here outlives it.
    rmSync(draftsDir(), { recursive: true, force: true })
  }

  has(id: string): boolean {
    return this.drafts.has(id)
  }

  get(id: string): Session | undefined {
    return this.drafts.get(id)
  }

  all(): Session[] {
    return [...this.drafts.values()]
  }

  private require(id: string): Session {
    const draft = this.drafts.get(id)
    if (!draft) throw new Error('That session no longer exists.')
    if (draft.placeChanging) throw new Error('This session is being created. Wait for it, then try again.')
    return draft
  }

  async create(opts: CreateSessionOptions): Promise<SessionMeta> {
    const place = await resolvePlace(opts)
    const meta: SessionMeta = { ...newSessionMeta(place, { ...opts, title: undefined, prompt: undefined }), draft: { separate: place.separate, git: place.git } }
    this.keep(this.host.build({ meta, findings: [], artifacts: [], agentArtifacts: [], comments: [], chats: { [meta.activeChat]: { items: [], attached: [] } } }))
    this.prepare(place)
    return meta
  }

  private keep(draft: Session) {
    this.drafts.set(draft.meta.id, draft)
    for (const chat of draft.chats.values()) this.host.register(chat)
  }

  /** The same draft in another project, on that project's defaults. Its references to the old project's files go. */
  async move(id: string, project: string): Promise<SessionMeta> {
    this.require(id)
    const place = await resolvePlace({ project })
    const { meta, attachables } = this.require(id)
    const moved = meta.project !== place.project.path
    meta.project = place.project.path
    meta.cwd = place.project.path
    this.setPlace(meta, place)
    if (moved) for (const a of attachables.list.filter((a) => a.kind === 'file-ref')) attachables.delete(a.id)
    this.host.metaChanged(meta)
    return meta
  }

  /** Another environment or branch choice: nothing exists yet, so only the choice changes. */
  async reconfigure(id: string, change: SessionPlaceChange): Promise<SessionMeta> {
    const before = this.require(id).meta
    const kept = findEnvironment(getSettings().projects[before.project], before.environment?.id)?.id
    const place = await resolvePlace({ project: before.project, environment: change.environment ?? kept, worktree: change.worktree ?? before.draft?.separate })
    const { meta } = this.require(id)
    this.setPlace(meta, place)
    this.host.metaChanged(meta)
    return meta
  }

  private setPlace(meta: SessionMeta, place: ResolvedPlace) {
    const { environment, separate, git } = place
    meta.environment = { id: environment.id, name: environment.name }
    meta.startUrl = environment.url?.trim() || undefined
    meta.draft = { separate, git }
    this.prepare(place)
  }

  /** The base branch is brought up to date while the person writes, so that Send does not wait for it. */
  private prepare({ project, environment, separate }: ResolvedPlace) {
    if (!separate) return
    worktreeBase(project.path, environment.branch)
      .then((base) => prepareBase(project.path, base))
      .catch((err: unknown) => console.warn('Could not prepare the base branch:', err))
  }

  /** Drops a draft and its staged files; nothing while its session is being created. */
  discard(id: string) {
    const draft = this.drafts.get(id)
    if (!draft || draft.placeChanging) return
    this.drafts.delete(id)
    draft.dispose()
    for (const chatId of draft.chats.keys()) this.host.unregister(chatId)
    rmSync(draftFilesDir(id), { recursive: true, force: true })
  }

  /** The project is being removed: its drafts go. */
  async removeProject(project: string) {
    for (const draft of this.all()) {
      if (draft.meta.project !== project) continue
      this.discard(draft.meta.id)
      this.host.deleted(draft.meta.id)
    }
  }

  dispose() {
    for (const draft of this.drafts.values()) draft.dispose()
  }
}
