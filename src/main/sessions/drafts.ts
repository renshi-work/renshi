import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { cp } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { FileRef } from '../../features/project-files/shared'
import { detectTests } from '../../features/tests/main'
import type { Attachable } from '../../shared/attachables'
import { findEnvironment } from '../../shared/core/environments'
import type { ChatId } from '../../shared/core/ids'
import { errorMessage } from '../../shared/core/errors'
import { isNoProject } from '../../shared/core/no-project'
import type { ChatMeta, CreateSessionOptions, SessionMeta, SessionPlaceChange } from '../../shared/core/sessions'
import type { MessagePart } from '../../shared/core/transcript'
import type { Chat } from '../chats/chat'
import { isRecord, readJson, writeFileAtomic } from '../platform'
import { branchExists, pickedBase, worktreeBase } from '../platform/git'
import { getProject } from '../projects/projects'
import { createWorktree, pickUpWorktree, prepareBase, undoWorktree, type CopySession, type CreatedWorktree, type PlannedWorktree } from '../projects/worktrees'
import { getSettings } from '../settings'
import { reportError } from '../telemetry'
import { filesDir } from './briefing'
import { ensureFilesDir } from './files'
import { filesFolders } from './legacy-files-folder'
import { environmentRef, makeNoProjectFolder, newSessionMeta, placeFolder, resolvePlace, undoNoProjectFolder, type ResolvedPlace } from './place'
import type { Session } from './session'
import { draftFilesDir, removeSession, saveSessionNow, type StoredSession } from './store'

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
  /** The draft is a session now, saved: it joins the others. */
  adopt(session: Session): void
  /** A saved session has that id, or works in that folder. */
  uses(session: { id: string; cwd?: string }): boolean
  /** Its usage event. */
  created(chat: ChatMeta): void
  /** The saved sessions working in a separate copy of that project: a branch in use is named after its session. */
  copySessions(project: string): CopySession[]
}

/**
 * A sent first message while its session is being made, beside its staged attachments (`MESSAGE`): what brings it back
 * when the app stops in between. `copy`: the branch and folder being made for it.
 */
interface SentMessage {
  version: 1
  meta: SessionMeta
  parts: MessagePart[]
  attachables: Attachable[]
  copy?: PlannedWorktree
}

const MESSAGE = 'message.json'
const messageFile = (id: string) => join(draftFilesDir(id), MESSAGE)
const isSentMessage = (v: unknown) => isRecord(v) && v.version === 1 && isRecord(v.meta) && Array.isArray(v.meta.chats) && Array.isArray(v.parts) && Array.isArray(v.attachables)

/**
 * The records the features write in an Attachable's folder, holding the same data (its paths included): the agent is
 * pointed at them ("Machine-readable copy"), so each is written again with the session's paths.
 */
const RECORDS = ['upload.json', 'ref.json', 'item.json', 'quote.json', 'annotation.json', 'screenshot.json', 'clip.json', 'recording.json', 'download.json']

/** A path inside `from`, in `to`; any other as it is. */
const movedPath = (path: string, from: string, to: string) => (path === from || path.startsWith(from + sep) ? to + path.slice(from.length) : path)

/**
 * The sessions whose first message is not sent yet (GLOSSARY.md, Draft session): real `Session`s in memory only, apart
 * from `SessionManager`'s. No branch, no copy, no saved file, nothing in the project; what is attached meanwhile is
 * staged in the app's data folder (`draftFilesDir`).
 */
export class SessionDrafts {
  private drafts = new Map<string, Session>()

  /** The sent messages that came back, for a window that did not hear it (`returned`). */
  private messages = new Map<string, MessagePart[]>()
  /** The last run's unfinished copies being removed. */
  private recovering: Promise<unknown> = Promise.resolve()
  /** The window closed: what is being created is undone, its message kept for the next launch. */
  private closed = false

  constructor(private host: DraftsHost) {}

  /**
   * At launch, once the sessions are loaded: a message sent while the app stopped comes back as its project's draft, the
   * unfinished copy (or No-project folder) made for it removed, unless it holds changes. Everything else staged goes.
   */
  recover() {
    const folder = dirname(draftFilesDir('x'))
    const undone: Promise<unknown>[] = []
    for (const id of existsSync(folder) ? readdirSync(folder) : []) {
      const sent = readJson<SentMessage | null>(messageFile(id), { fallback: null, guard: isSentMessage, cache: true })
      if (sent?.copy && !this.host.uses({ id, cwd: sent.copy.cwd })) {
        undone.push(undoWorktree(sent.meta.project, sent.copy, { keepChanges: true }).catch((err: unknown) => console.warn('Could not remove an unfinished copy:', errorMessage(err))))
      }
      const noProject = !!sent && isNoProject(sent.meta.project)
      if (sent && noProject && !this.host.uses({ id, cwd: sent.meta.cwd })) undoNoProjectFolder(sent.meta.cwd)
      if (!sent || this.host.uses({ id }) || !(noProject || getProject(sent.meta.project))) {
        rmSync(draftFilesDir(id), { recursive: true, force: true })
        continue
      }
      try {
        this.revive(sent)
      } catch (err) {
        console.error('Could not bring a sent message back:', err)
        reportError(err)
      }
    }
    this.recovering = Promise.all(undone)
  }

  private revive({ copy: _, ...sent }: SentMessage) {
    const { meta, parts, attachables } = sent
    const [chat] = meta.chats
    chat.status = 'idle'
    delete chat.turnStartedAt
    const attached = [...new Set(parts.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))]
    this.keep(this.host.build({ meta, findings: [], artifacts: attachables, agentArtifacts: [], comments: [], fileComments: [], chats: { [chat.id]: { items: [], attached } } }))
    this.messages.set(meta.id, parts)
    // Still there if the app quits again before it is sent; the copy is dealt with.
    writeFileAtomic(messageFile(meta.id), JSON.stringify(sent))
  }

  /** The drafts holding a message that came back, once those being created are settled. */
  async returned(): Promise<{ meta: SessionMeta; parts: MessagePart[] }[]> {
    await this.recovering
    await Promise.allSettled(this.all().map((d) => d.placing))
    return this.all().flatMap((d) => {
      const parts = this.messages.get(d.meta.id)
      return parts ? [{ meta: d.meta, parts }] : []
    })
  }

  /** The window's new document knows none of the drafts: those without a sent message go. */
  windowReloaded() {
    for (const { meta } of this.all()) if (!this.messages.has(meta.id)) this.discard(meta.id)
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
    const meta: SessionMeta = { ...newSessionMeta(place, { ...opts, title: undefined, prompt: undefined }), draft: { separate: !!place.copyOf, git: place.git, ...(place.copy && { copy: place.copy }) } }
    this.keep(this.host.build({ meta, findings: [], artifacts: [], agentArtifacts: [], comments: [], fileComments: [], chats: { [meta.activeChat]: { items: [], attached: [] } } }))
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
    const { meta, attachables, browsers } = this.require(id)
    const moved = meta.project !== place.project
    meta.project = place.project
    meta.cwd = placeFolder(place.project, id)
    this.setPlace(meta, place)
    if (moved) for (const a of attachables.list.filter((a) => a.kind === 'file-ref')) attachables.delete(a.id)
    // Its browsers answer with the new project's HTTP sign-ins.
    browsers.syncSignIns()
    this.host.metaChanged(meta)
    return meta
  }

  /** Another environment or branch choice: nothing exists yet, so only the choice changes. */
  async reconfigure(id: string, change: SessionPlaceChange): Promise<SessionMeta> {
    const before = this.require(id).meta
    if (isNoProject(before.project)) throw new Error('A session in No project has no environment or folder to choose.')
    const kept = findEnvironment(getSettings().projects[before.project], before.environment?.id)?.id
    // A branch chosen for the copy stays across an environment change; the project folder drops it.
    const copy = change.worktree === false ? undefined : (change.copy ?? before.draft?.copy)
    const worktree = change.copy ? true : (change.worktree ?? before.draft?.separate)
    const place = await resolvePlace({ project: before.project, environment: change.environment ?? kept, worktree, copy })
    const { meta, browsers } = this.require(id)
    this.setPlace(meta, place)
    // The environment's HTTP sign-ins.
    browsers.syncSignIns()
    this.host.metaChanged(meta)
    return meta
  }

  private setPlace(meta: SessionMeta, place: ResolvedPlace) {
    const { environment, copyOf, git, copy } = place
    meta.environment = environmentRef(environment)
    meta.startUrl = environment?.url?.trim() || undefined
    meta.draft = { separate: !!copyOf, git, ...(copy && { copy }) }
    this.prepare(place)
  }

  /** The base branch is brought up to date while the person writes, so that Send does not wait for it. */
  private prepare({ copyOf, environment, copy }: ResolvedPlace) {
    if (!copyOf) return
    const root = copyOf.path
    // A branch picked up from origin only is fetched too; a local one is used as it is.
    const base: Promise<string | null> =
      copy && 'existing' in copy
        ? branchExists(root, copy.existing).then((local) => (local ? null : `origin/${copy.existing}`))
        : copy?.base
          ? pickedBase(root, copy.base)
          : worktreeBase(root, environment?.branch)
    base
      .then((ref) => (ref ? prepareBase(root, ref) : true))
      .catch((err: unknown) => console.warn('Could not prepare the base branch:', err))
  }

  /**
   * Drops a draft, its browsers and its staged files; nothing while its session is being created. Its Private browsers'
   * storage is cleared and the extensions told, as for a deleted session, with no word to the window of a draft gone.
   */
  discard(id: string) {
    const draft = this.drafts.get(id)
    if (!draft || draft.placeChanging) return
    this.drafts.delete(id)
    this.messages.delete(id)
    draft.browsers.discard()
    draft.dispose()
    for (const chatId of draft.chats.keys()) this.host.unregister(chatId)
    rmSync(draftFilesDir(id), { recursive: true, force: true })
  }

  // ---- the first message ------------------------------------------------------

  /**
   * The first message is sent: the draft becomes a session, with the same id and chat. Its branch and copy (a row of the
   * turn) or its No-project folder, its attachments moved in, then saved, listed and its setup script started. A failure leaves the draft as it
   * was, with no branch, folder or file of it anywhere, and rejects with git's own words.
   */
  place(draft: Session, words: string, parts: MessagePart[]): Promise<void> {
    if (draft.placeChanging || !this.drafts.has(draft.meta.id)) return Promise.reject(new Error('This session is already being created.'))
    draft.placeChanging = true
    const placing = this.makeSession(draft, words.replace(/\s+/g, ' ').trim(), parts).finally(() => {
      draft.placeChanging = false
      draft.placing = undefined
    })
    draft.placing = placing
    return placing
  }

  private async makeSession(draft: Session, words: string, parts: MessagePart[]) {
    const { meta } = draft
    const { id } = meta
    const chat = draft.active
    const message: SentMessage = { version: 1, meta, parts, attachables: draft.attachables.list }
    const keepMessage = () => writeFileAtomic(messageFile(id), JSON.stringify(message))
    /** What was made for it, to undo. */
    let copy: CreatedWorktree | undefined
    let ownFolder: string | undefined
    let target: string | undefined
    let place: ResolvedPlace
    this.messages.set(id, parts)
    try {
      keepMessage()
      place = await resolvePlace({ project: meta.project, environment: meta.environment?.id, worktree: meta.draft?.separate, copy: meta.draft?.copy })
      if (isNoProject(place.project)) {
        ownFolder = meta.cwd
        await makeNoProjectFolder(ownFolder)
      }
      if (place.copyOf) {
        const existing = place.copy && 'existing' in place.copy ? place.copy.existing : undefined
        const row = { id: randomUUID(), kind: 'tool' as const, name: existing ? 'Existing branch' : 'New branch', ts: Date.now() }
        const onBranch = (planned: PlannedWorktree) => {
          message.copy = planned
          keepMessage()
          chat.upsert({ ...row, input: { name: planned.branch }, status: 'running' })
        }
        if (existing) {
          copy = await pickUpWorktree(place.copyOf, existing, place.environment?.branch, { onBranch, sessions: this.host.copySessions(place.project) })
        } else {
          // The final name from the start; without it (Settings › Git), the branch keeps its generated one.
          const title = getSettings().renameBranches ? words.slice(0, 48) : undefined
          const picked = place.copy && 'base' in place.copy ? place.copy.base : undefined
          copy = await createWorktree(place.copyOf, title, place.environment?.branch, { base: picked, onBranch })
        }
        const { worktree, start, remoteAnswered, tracked } = copy
        const started = existing
          ? `Picked up ${worktree.branch}${tracked ? ` from ${tracked}` : ''} at ${start.sha} ${start.subject}.`
          : `Started from ${worktree.base} at ${start.sha} ${start.subject}.`
        const output = [started, ...(remoteAnswered ? [] : ['The remote did not answer, so this is the last commit fetched.'])]
        chat.upsert({ ...row, input: { name: worktree.branch }, status: 'done', output: output.join('\n') })
      }
      await draft.uploads.copied()
      // A file its browsers are downloading goes with it once it is in, or cancelled (the message box says so meanwhile).
      await draft.downloads.settled()
      // The copy a stop would bring back holds the downloads as they ended, not as they were at Send.
      message.attachables = draft.attachables.list
      keepMessage()
      const cwd = copy?.cwd ?? meta.cwd
      const legacyFiles = filesFolders(cwd).legacy || undefined
      target = filesDir({ ...meta, cwd, legacyFiles })
      const staging = draftFilesDir(id)
      const staged = new Set(draft.attachables.list.map((a) => a.id))
      if (staged.size) {
        ensureFilesDir(target)
        await cp(staging, target, { recursive: true, filter: (path) => path !== messageFile(id) })
      }
      // Its folder's Playwright configs, before the first message: its briefing names the config, and the test tabs a
      // draft showed from the project folder stay open.
      draft.seedTests(await detectTests(cwd))
      if (this.closed) throw new Error('The window was closed.')
      // From here on nothing waits: what is attached next already finds the session in its folder.
      this.settle(draft, place, { target, staged, legacyFiles, copy })
    } catch (err) {
      if (copy) await undoWorktree(meta.project, { cwd: copy.cwd, ...copy.worktree }).catch((e: unknown) => console.warn('Could not remove the copy:', errorMessage(e)))
      else if (ownFolder) undoNoProjectFolder(ownFolder)
      else if (target) rmSync(target, { recursive: true, force: true })
      if (!this.closed) rmSync(messageFile(id), { force: true })
      throw err
    }
    this.drafts.delete(id)
    this.messages.delete(id)
    try {
      this.host.adopt(draft)
      draft.adoptTitle(words, chat.meta.provider)
      draft.save()
      draft.placed()
      this.host.metaChanged(meta)
      this.host.created(chat.meta)
      const script = place.settings.setupScript?.trim()
      if (meta.worktree && script) void draft.runSetup(script, chat)
      rmSync(draftFilesDir(id), { recursive: true, force: true })
    } catch (err) {
      // The session exists and its message goes out: nothing to give back. What is left staged goes at the next launch.
      console.error('After creating a session:', err)
      reportError(err)
    }
  }

  /** The draft in its folder, saved as a session; as it was when that fails. Its attachments' paths are the new ones. */
  private settle(
    draft: Session,
    { environment }: ResolvedPlace,
    { target, staged, legacyFiles, copy }: { target: string; staged: ReadonlySet<string>; legacyFiles?: true; copy?: CreatedWorktree }
  ) {
    const { meta } = draft
    const staging = draftFilesDir(meta.id)
    const cwd = copy?.cwd ?? meta.cwd
    const before = { meta: { ...meta }, paths: draft.attachables.list.map((a) => ({ a, dir: a.dir, path: 'path' in a ? a.path : undefined })) }
    try {
      for (const a of draft.attachables.list) {
        const dir = movedPath(a.dir, staging, target)
        // Attached while the others were being copied.
        if (!staged.has(a.id)) {
          ensureFilesDir(target)
          cpSync(a.dir, dir, { recursive: true })
        }
        a.dir = dir
        if (a.kind === 'file-ref') repointFile(a, meta.project, cwd)
        else if ('path' in a) a.path = movedPath(a.path, staging, target)
        for (const record of RECORDS) if (existsSync(join(dir, record))) writeFileSync(join(dir, record), JSON.stringify(a, null, 2))
      }
      const now = Date.now()
      // As it is now: edited while the copy was being made, the place has the old one.
      const current = findEnvironment(getSettings().projects[meta.project], environment?.id) ?? environment
      Object.assign(meta, {
        cwd,
        worktree: copy?.worktree,
        legacyFiles,
        environment: environmentRef(current),
        startUrl: current?.url?.trim() || undefined,
        createdAt: now,
        updatedAt: now,
        activityAt: now
      })
      delete meta.draft
      saveSessionNow(draft.data)
    } catch (err) {
      for (const { a, dir, path } of before.paths) Object.assign(a, { dir }, path !== undefined && { path })
      Object.assign(meta, before.meta)
      removeSession(meta.id)
      throw err
    }
  }

  /** The project is being removed: its drafts go. One being created becomes a session first, which goes with the others. */
  async removeProject(project: string) {
    for (const draft of this.all()) {
      if (draft.meta.project !== project) continue
      await draft.placing?.catch(() => {})
      if (!this.drafts.has(draft.meta.id)) continue
      this.discard(draft.meta.id)
      this.host.deleted(draft.meta.id)
    }
  }

  dispose() {
    this.closed = true
    for (const draft of this.drafts.values()) draft.dispose()
  }
}

/** The same file in the session's copy; the project folder's when the copy does not have it (never committed). */
function repointFile(ref: FileRef, project: string, cwd: string) {
  const rel = relative(project, ref.path)
  if (cwd === project || rel.startsWith('..') || isAbsolute(rel)) return
  const path = join(cwd, rel)
  const info = statSync(path, { throwIfNoEntry: false })
  if (!info) return
  ref.path = path
  if (info.isFile()) ref.size = info.size
}
