import { app } from 'electron'
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, sep } from 'node:path'
import { FILES_FOLDER } from '../../shared/core/legacy-names'
import { autoChatName } from '../../shared/chats'
import { isRecord, readJson, writeFileAtomic } from '../platform'
import type { AgentArtifact, ArtifactComment } from '../../features/agent-artifacts/shared'
import type { ProjectFileComment } from '../../features/project-files/shared'
import type { Attachable } from '../../shared/attachables'
import type { ChatId } from '../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import type { ContextUsage, PermissionMode, ProviderId } from '../../shared/core/agents'
import type { Finding, FindingCounts } from '../../features/findings/shared'
import type { TranscriptItem } from '../../shared/core/transcript'
import type { Recording } from '../../features/captures/shared'
import type { StoredChat } from '../chats/host'
import { filesFolders, renameChatPaths, renameSessionPaths } from './legacy-files-folder'

/**
 * Sessions on disk (format 2):
 *   sessions/<id>.json                    { version: 2, meta, findings, artifacts, agentArtifacts, comments, fileComments }
 *   sessions/<id>/chats/<chatId>.json     { items, attached, queue?, queuePaused?, knowledge? }
 * Files from before chats (format 1, one file per session) are converted on load; the original
 * is kept in sessions-v1-backup/<id>.json.
 */
const VERSION = 2

/** A chat's transcript and what goes out with its next message (declared with the chat, which owns it). */
export type { StoredChat }

export interface StoredSession {
  meta: SessionMeta
  findings: Finding[]
  artifacts: Attachable[]
  /** The agent's artifacts (files in .renshi/artifacts) and the user's comments on them. */
  agentArtifacts: AgentArtifact[]
  comments: ArtifactComment[]
  /** The user's comments on the project's files, kept here only. */
  fileComments: ProjectFileComment[]
  /** Every chat's transcript, by chat id. */
  chats: Record<ChatId, StoredChat>
}

interface SessionFile {
  version: typeof VERSION
  meta: SessionMeta
  findings: Finding[]
  artifacts: Attachable[]
  agentArtifacts?: AgentArtifact[]
  comments?: ArtifactComment[]
  fileComments?: ProjectFileComment[]
}

const userData = () => app.getPath('userData')
const dir = () => join(userData(), 'sessions')
const backupDir = () => join(userData(), 'sessions-v1-backup')
const sessionFile = (id: string) => join(dir(), `${id}.json`)
/** The session's own folder in userData (its chats, its findings' screenshots), removed with it. */
export const sessionDataDir = (id: string) => join(dir(), id)
/** Where a draft's attachments wait for its folder (sessions/drafts.ts); this shape, as `files.ts` and `keptFile` refuse any other. */
export const draftFilesDir = (id: string) => join(userData(), 'session-drafts', FILES_FOLDER, 'sessions', id)
const chatsDir = (sessionId: string) => join(dir(), sessionId, 'chats')
const chatFile = (sessionId: string, chatId: string) => join(chatsDir(sessionId), `${chatId}.json`)
// Notes are saved on their own: they change while the transcript does not, and the reverse.

// ---- format 1 -----------------------------------------------------------------

/** A session file from before chats: the agent's settings and transcript lived on the session. */
interface V1Session {
  meta: Omit<SessionMeta, 'chats' | 'activeChat'> & {
    provider?: ProviderId
    permissionMode?: PermissionMode
    model?: string
    effort?: string
    fast?: boolean
    status?: string
    providerSessionId?: string
    unread?: boolean
    waiting?: boolean
    contextUsage?: ContextUsage
    counts?: FindingCounts
  }
  items: TranscriptItem[]
  findings?: Finding[]
  artifacts?: Attachable[]
  attached?: string[]
  pendingRecordings?: LegacyRecording[]
}

type LegacyRecording = Omit<Recording, 'kind' | 'createdAt'> & Partial<Pick<Recording, 'kind' | 'createdAt'>>

/** Before artifacts, recordings had no kind, waited in `pendingRecordings` and rode on messages as `recordings`. */
function adoptLegacyRecordings(s: V1Session) {
  const recording = (r: LegacyRecording): Recording => ({ ...r, kind: 'recording', createdAt: r.createdAt ?? r.startedAt })
  const sent: Attachable[] = []
  for (const item of s.items) {
    const old = item as { recordings?: LegacyRecording[] }
    if (item.kind !== 'user' || !old.recordings) continue
    item.artifacts = old.recordings.map(recording)
    delete old.recordings
    sent.push(...item.artifacts)
  }
  const pending = (s.pendingRecordings ?? []).map(recording)
  delete s.pendingRecordings
  s.artifacts ??= [...sent, ...pending]
  s.attached ??= pending.map((r) => r.id)
}

/**
 * Turns a format-1 session into a session with one chat holding its agent settings and transcript.
 * The chat keeps the session's browser partition, so its logins survive.
 */
export function migrateV1(v1: V1Session): { file: SessionFile; chat: StoredChat } {
  adoptLegacyRecordings(v1)
  const { provider, permissionMode, model, effort, fast, providerSessionId, unread, contextUsage, counts, ...meta } = v1.meta
  const chatId = `${meta.id}-c1` as ChatId
  const firstMessage = v1.items.find((i) => i.kind === 'user')?.text
  const chat: ChatMeta = {
    id: chatId,
    sessionId: meta.id,
    name: autoChatName(1, { prompt: firstMessage }),
    autoName: true,
    slot: 1,
    provider: provider ?? 'claude',
    model,
    effort,
    fast,
    permissionMode: permissionMode ?? 'ask',
    status: 'idle',
    unread,
    providerSessionId,
    contextUsage,
    counts,
    // The partition format-1 sessions used (before the vQA rename): it holds their cookies.
    browserPartition: `persist:oc-${meta.id}`,
    createdAt: meta.createdAt,
    lastActiveAt: meta.updatedAt
  }
  // Fields of the session's old agent that are not the chat's either.
  delete (meta as { status?: unknown }).status
  delete (meta as { waiting?: unknown }).waiting
  const artifacts = (v1.artifacts ?? []).map((a) => (a.kind === 'test-batch' ? a : { ...a, capturedIn: chatId }))
  for (const item of v1.items) {
    if (item.kind === 'user' && item.artifacts) item.artifacts = item.artifacts.map((a) => (a.kind === 'test-batch' ? a : { ...a, capturedIn: chatId }))
  }
  return {
    file: {
      version: VERSION,
      meta: { ...meta, project: meta.project ?? meta.cwd, counts, chats: [chat], activeChat: chatId },
      findings: (v1.findings ?? []).map((f) => ({ ...f, chatId })),
      artifacts
    },
    chat: { items: v1.items, attached: v1.attached ?? [] }
  }
}

/** Converts one format-1 file: backup, chat file, then the session file (the last write commits it). */
function migrateFile(name: string, raw: string, v1: V1Session): SessionFile {
  const { file, chat } = migrateV1(v1)
  writeFileAtomic(join(backupDir(), name), raw)
  writeFileAtomic(chatFile(file.meta.id, file.meta.activeChat), JSON.stringify(chat))
  writeFileAtomic(join(dir(), name), JSON.stringify(file))
  return file
}

// ---- loading ------------------------------------------------------------------

/** Read at every message: one of another shape counts as none, and the agent is told its whole briefing again. */
const isKnowledge = (v: unknown) => isRecord(v) && [v.known, v.start ?? v.known, v.left ?? v.known].every((b) => isRecord(b) && Array.isArray(b.sections)) && [v.told ?? [], v.unsure ?? []].every(Array.isArray)

/** A chat's transcript; a broken file is kept aside (json-file.ts), so the chat's next save never writes over it. */
function loadChat(sessionId: string, chatId: ChatId): StoredChat {
  const guard = (v: unknown) => isRecord(v) && (v.items === undefined || Array.isArray(v.items)) && (v.attached === undefined || Array.isArray(v.attached))
  const chat = readJson<Partial<StoredChat>>(chatFile(sessionId, chatId), { fallback: {}, guard })
  const queue = chat.queue?.length ? chat.queue : undefined
  // A queue found on load waits for Resume: the app quit (or the chat closed) before it went out.
  const { knowledge } = chat
  return {
    items: chat.items ?? [],
    attached: chat.attached ?? [],
    ...(queue && { queue, queuePaused: true as const }),
    ...(isKnowledge(knowledge) && { knowledge })
  }
}

/** A session's shape: its meta with an id, and chats (format 2, a newer format is left to be skipped) or items (format 1). */
function isSessionFile(v: unknown): boolean {
  if (!isRecord(v) || !isRecord(v.meta) || typeof v.meta.id !== 'string') return false
  return 'version' in v ? v.version !== VERSION || Array.isArray(v.meta.chats) : Array.isArray(v.items)
}

export function loadSessions(): StoredSession[] {
  mkdirSync(dir(), { recursive: true })
  const sessions: StoredSession[] = []
  for (const name of readdirSync(dir())) {
    if (!name.endsWith('.json')) continue
    try {
      // A broken file is kept aside (json-file.ts) and named at launch; the other sessions still open.
      const parsed = readJson<SessionFile | V1Session | null>(join(dir(), name), { fallback: null, guard: isSessionFile })
      if (!parsed) continue
      if ('version' in parsed && parsed.version !== VERSION) {
        console.error(`Skipping session file ${name}: format ${parsed.version} is newer than this app.`)
        continue
      }
      const file = 'version' in parsed ? parsed : migrateFile(name, readFileSync(join(dir(), name), 'utf8'), parsed)
      const { meta } = file
      // Sessions from before projects existed worked in their project folder.
      meta.project ??= meta.cwd
      // Sessions from before `activityAt` keep the order and "3h" they had (`updatedAt`): opening one, which moves
      // `updatedAt`, does not move its card.
      meta.activityAt ??= meta.updatedAt
      // The files folder in a session's working folder had the app's old name: moved once, saved paths read anew;
      // where it stays, the session keeps using it.
      const folder = filesFolders(meta.cwd)
      renameSessionPaths(file, folder)
      if (folder.legacy) meta.legacyFiles = true
      else delete meta.legacyFiles
      const chats: Record<ChatId, StoredChat> = {}
      for (const chat of meta.chats) {
        // Anything still marked as in flight was cut off when the app last quit.
        chat.status = 'idle'
        chat.waiting = false
        delete chat.waitingFor
        delete chat.turnStartedAt
        // Which face the chat pane showed, from when the browser lived there (Chat | Browser switch).
        delete (chat as { view?: unknown }).view
        const stored = loadChat(meta.id, chat.id)
        renameChatPaths(stored, folder)
        // The sidebar's copy of the queue, from the queue itself (paused on load).
        chat.queued = stored.queue?.length || undefined
        chat.queuePaused = stored.queuePaused
        for (const item of stored.items) {
          if (item.kind === 'assistant') item.streaming = false
          if (item.kind === 'tool' && item.status === 'running') {
            item.status = 'error'
            item.output = item.output ?? 'Interrupted when the app closed.'
          }
        }
        chats[chat.id] = stored
      }
      if (!meta.chats.length) continue
      sessions.push({
        meta,
        findings: file.findings ?? [],
        artifacts: file.artifacts ?? [],
        agentArtifacts: file.agentArtifacts ?? [],
        comments: file.comments ?? [],
        fileComments: file.fileComments ?? [],
        chats
      })
    } catch (err) {
      console.error(`Skipping unreadable session file ${name}:`, err)
    }
  }
  return sessions.sort((a, b) => b.meta.updatedAt - a.meta.updatedAt)
}

// ---- saving -------------------------------------------------------------------

/** Pending writes by file: transcripts change many times a second while streaming. */
const timers = new Map<string, NodeJS.Timeout>()
const pending = new Map<string, () => string>()
/** Files whose last write failed: logged once until one succeeds. */
const failing = new Set<string>()
const SAVE_MS = 600
/** A full disk is more often than not a passing state: the content stays pending and is tried again. */
const RETRY_MS = 5_000

function arm(file: string, ms: number) {
  if (timers.has(file)) return
  timers.set(
    file,
    setTimeout(() => {
      timers.delete(file)
      if (!write(file)) arm(file, RETRY_MS)
    }, ms)
  )
}

/** Writes the file's latest content (serialized now); false when the disk refused it, which is then logged once. */
function write(file: string): boolean {
  const latest = pending.get(file)
  if (!latest) return true
  try {
    writeFileAtomic(file, latest())
    pending.delete(file)
    failing.delete(file)
    return true
  } catch (err) {
    if (!failing.has(file)) console.error(`Could not save ${file}, will try again:`, err)
    failing.add(file)
    return false
  }
}

function schedule(file: string, serialize: () => string) {
  pending.set(file, serialize)
  arm(file, SAVE_MS)
}

function cancel(match: (file: string) => boolean) {
  for (const file of [...pending.keys(), ...timers.keys()]) {
    if (!match(file)) continue
    const t = timers.get(file)
    if (t) clearTimeout(t)
    timers.delete(file)
    pending.delete(file)
    failing.delete(file)
  }
}

/** Debounced save of the session's meta (with its chats' meta), findings, artifacts and comments. */
export function saveSession(s: StoredSession) {
  schedule(sessionFile(s.meta.id), () =>
    JSON.stringify({
      version: VERSION,
      meta: s.meta,
      findings: s.findings,
      artifacts: s.artifacts,
      // Whether the agent is writing is only true while the app runs.
      agentArtifacts: s.agentArtifacts.map((a) => ({ ...a, writing: undefined })),
      comments: s.comments,
      fileComments: s.fileComments
    } satisfies SessionFile)
  )
}

/** Debounced save of a chat's transcript, attachments and what its agent knows. */
export function saveChat(sessionId: string, chatId: ChatId, chat: StoredChat) {
  schedule(chatFile(sessionId, chatId), () =>
    JSON.stringify({
      items: chat.items,
      attached: chat.attached,
      queue: chat.queue?.length ? chat.queue : undefined,
      queuePaused: chat.queuePaused,
      knowledge: chat.knowledge
    } satisfies StoredChat)
  )
}

/** Writes a session and its chats now; throws when the disk refuses one (a session just made must be on disk). */
export function saveSessionNow(s: StoredSession) {
  saveSession(s)
  for (const [id, chat] of Object.entries(s.chats) as [ChatId, StoredChat][]) saveChat(s.meta.id, id, chat)
  for (const file of [...Object.keys(s.chats).map((id) => chatFile(s.meta.id, id)), sessionFile(s.meta.id)]) {
    const latest = pending.get(file)
    if (latest) writeFileAtomic(file, latest())
    cancel((f) => f === file)
  }
}

export function flushSessions() {
  for (const t of timers.values()) clearTimeout(t)
  timers.clear()
  for (const file of [...pending.keys()]) write(file)
  pending.clear()
}

/** Removes a deleted chat's transcript file. */
export function removeChat(sessionId: string, chatId: ChatId) {
  const file = chatFile(sessionId, chatId)
  cancel((f) => f === file)
  rmSync(file, { force: true })
}

export function removeSession(id: string) {
  const own = join(dir(), id)
  cancel((file) => file === sessionFile(id) || file.startsWith(own + sep))
  rmSync(sessionFile(id), { force: true })
  rmSync(own, { recursive: true, force: true })
}
