import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { containedPath, isRecord, writeJsonAtomic } from '../../../main/platform'
import type { Track } from '../../../shared/core/telemetry-events'
import type { Handlers } from '../../../shared/ipc-contract'
import { MAX_SKILL_NAME, OWN_SKILL_NAME, chatgptSkillId, skillSlug, type AppSkill, type ChatgptSkillsCalls, type ChatgptSkillsStatus, type ChatgptSkillsView } from '../shared'
import { parseFrontMatter } from './front-matter'
import { isSkillFile, withoutCaseTwins } from './settings'

/**
 * The ChatGPT account's skills (ChatGPT → Skills), read with Codex's own ChatGPT sign-in as Codex reads them for a cloud
 * thread: ChatGPT's private `hazelnuts` API, all of it in this file. Each copy is kept in Renshi's data folder, read
 * again only when its version or checksum changed. Names, descriptions, ids, contents and tokens are never logged or
 * sent: telemetry gets counts.
 */

const API = 'https://chatgpt.com/backend-api/hazelnuts'
const LIST_URL = `${API}?scope=installed&include_plugin_skills=false&include_permissions=true`
/** A copy older than this is read again when Settings → Skills lists them or a chat starts. */
export const STALE_MS = 10 * 60_000
/** A read that failed is not tried again by itself before this long. */
const RETRY_MS = 60_000
export const MAX_FILE_BYTES = 5 * 1024 * 1024
export const MAX_SKILL_BYTES = 20 * 1024 * 1024
const TIMEOUT_MS = 30_000
const PARALLEL = 4
/** The copy's list, in the account's folder. */
const MANIFEST = 'skills.json'
/** The account last read (its `accountKey`, never its id), in the copies' folder: its copy is given at launch, before Codex's status is known. */
const LAST_ACCOUNT = 'last-account'
const ACCOUNT_KEY = /^[0-9a-f]{16}$/

/** Codex's ChatGPT sign-in: the token and the Codex workspace picked. */
export interface ChatgptSignIn {
  accessToken: string
  accountId: string
}

/** What the ChatGPT skills need from the app (core's index.ts gives it). */
export interface ChatgptSkillsHost {
  /** Codex's own ChatGPT sign-in, read again at each call; undefined when Codex is not on one (an API key, a provider, not ready). */
  signIn(): ChatgptSignIn | undefined
  /** Has Codex refresh its expired token (Codex writes its sign-in, Renshi never does); rejects when it could not. */
  refreshSignIn(): Promise<void>
  fetch(url: string, init: RequestInit): Promise<Response>
  /** Where the copies are kept: `chatgpt-skills` in Renshi's data folder. */
  folder: string
  now(): number
  /** The view changed (the `changed` event). */
  changed(view: ChatgptSkillsView): void
  track: Track
}

export interface ChatgptSkills {
  /** The skills and their status, in memory. */
  view(): ChatgptSkillsView
  /**
   * The copy's skills, as `SkillSettings.chatgptSkills`: none when Codex is not on its ChatGPT sign-in; before Codex's
   * status is first looked at, the copy of the account read last (`last-account`).
   */
  skills(): AppSkill[]
  /** Codex's status was looked at (from then on no sign-in is signed out), or its account or workspace changed: a new account's copy is loaded and read. */
  check(): void
  /** Settings → Skills: the view now, an old copy read again without waiting. */
  list(): ChatgptSkillsView
  /** Reads them now ("Refresh"), or waits for the read under way. */
  refresh(): Promise<void>
  /** A chat's agent starts with the copy on disk; an old one is read again without waiting. */
  chatStarting(): void
}

/** One skill as `hazelnuts` lists it, the parts read here. */
export interface ListedSkill {
  id: string
  name: string
  description: string
  /** `latest_version_no`. */
  version: string
  checksum?: string
  /** Path → size in bytes. */
  files: Record<string, number>
}

/** A skill of the copy: what the manifest keeps, and the skill read from its folder. */
interface Entry {
  id: string
  version: string
  checksum?: string
  /** The listing's name and description, for a SKILL.md without its own. */
  name: string
  description: string
  /** Its folder, relative to the account's. */
  dir: string
  /** The text files kept, SKILL.md first. */
  files: string[]
  skill: AppSkill
}

interface Copy {
  /** The account's folder name (`accountKey`). */
  key: string
  readAt?: number
  entries: Map<string, Entry>
}

/** Why a read failed, in words that name nothing of the account (the log's). */
class ReadFailure extends Error {
  constructor(readonly kind: string) {
    super(kind)
  }
}

/** The account's folder: a hash of the Codex workspace's id, never the id. */
export const accountKey = (accountId: string) => createHash('sha256').update(accountId).digest('hex').slice(0, 16)

/** A folder name for ChatGPT's id or version: itself when plain, else a hash of it. */
const safeName = (text: string) => (/^[A-Za-z0-9_-]{1,80}$/.test(text) ? text : createHash('sha256').update(text).digest('hex').slice(0, 32))

/** The list ChatGPT gives: its enabled skills, ChatGPT's own (`system_…`) left out. Undefined for a shape this code does not know. */
export function parseSkillList(json: unknown): ListedSkill[] | undefined {
  if (!isRecord(json) || !Array.isArray(json.hazelnuts)) return undefined
  const listed: ListedSkill[] = []
  for (const entry of json.hazelnuts) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id) return undefined
    if (entry.id.startsWith('system_')) continue
    const { name, description, enabled, files, latest_version_no: version, check_sum_hash: checksum } = entry
    if (typeof name !== 'string' || typeof enabled !== 'boolean' || !isRecord(files)) return undefined
    if ((typeof version !== 'string' || !version) && typeof version !== 'number') return undefined
    if ((checksum != null && typeof checksum !== 'string') || (description != null && typeof description !== 'string')) return undefined
    const sizes: Record<string, number> = {}
    for (const [path, file] of Object.entries(files)) {
      if (!isRecord(file) || typeof file.length !== 'number') return undefined
      sizes[path] = file.length
    }
    if (enabled) listed.push({ id: entry.id, name, description: description ?? '', version: String(version), ...(checksum && { checksum }), files: sizes })
  }
  return listed
}

/** A file kept from a skill: SKILL.md, or a relative path that stays in the skill's folder (`isSkillFile`, the rule a user's copy is saved by). */
export const keptPath = (path: string) => path === 'SKILL.md' || (path.length <= 300 && !path.includes('\0') && isSkillFile(path))

const decoder = new TextDecoder('utf-8', { fatal: true })

/** The bytes as text, or undefined for a file that is not UTF-8 text (the agents get text files only). */
export function textOf(bytes: Uint8Array): string | undefined {
  try {
    const text = decoder.decode(bytes)
    return text.includes('\0') ? undefined : text
  } catch {
    return undefined
  }
}

/**
 * A ChatGPT skill as Renshi gives it: SKILL.md's front matter names it (else the listing's name, made a skill name) and
 * describes it; the other files go beside it. Undefined when no valid name comes of it.
 */
export function chatgptSkill(id: string, version: string, files: Record<string, string>, listed: { name: string; description: string }): AppSkill | undefined {
  const main = files['SKILL.md']
  if (main === undefined) return undefined
  const { data, body } = parseFrontMatter(main)
  const own = data.name?.trim()
  const name = own && OWN_SKILL_NAME.test(own) && own.length <= MAX_SKILL_NAME ? own : skillSlug(own || listed.name).replace(/-+$/, '')
  if (!OWN_SKILL_NAME.test(name)) return undefined
  const { 'SKILL.md': _, ...beside } = files
  return {
    id: chatgptSkillId(id),
    name,
    description: (data.description?.trim() || listed.description).trim(),
    body,
    ...(Object.keys(beside).length && { files: beside }),
    chatgpt: { id, version }
  }
}

/** At most `max` bytes of the answer; undefined when it has more. */
async function bytesOf(response: Response, max: number): Promise<Uint8Array | undefined> {
  if (Number(response.headers.get('content-length')) > max) {
    await response.body?.cancel()
    return undefined
  }
  if (!response.body) return new Uint8Array(await response.arrayBuffer())
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel()
      return undefined
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

async function mapLimit<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  const run = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await work(items[i]!)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}

/** An error's kind for the log: never its words, which may hold an address or an account's name. */
function failureKind(err: unknown): string {
  if (err instanceof ReadFailure) return err.kind
  if (!(err instanceof Error)) return 'unknown error'
  const cause = (err as { cause?: { code?: unknown } }).cause?.code
  return err.name === 'TimeoutError' ? 'timeout' : typeof cause === 'string' ? cause : ((err as NodeJS.ErrnoException).code ?? err.name)
}

/** The copy kept in `root` (the account's folder): each skill read again from its files, those that cannot be left out. */
function loadCopy(root: string, key: string): Copy {
  const entries = new Map<string, Entry>()
  let manifest: unknown
  try {
    manifest = JSON.parse(readFileSync(join(root, MANIFEST), 'utf8'))
  } catch {
    return { key, entries }
  }
  if (!isRecord(manifest) || !Array.isArray(manifest.skills)) return { key, entries }
  for (const saved of manifest.skills) {
    if (!isRecord(saved)) continue
    const { id, version, checksum, name, description, dir, files } = saved
    if (typeof id !== 'string' || typeof version !== 'string' || typeof name !== 'string' || typeof description !== 'string' || typeof dir !== 'string') continue
    if (checksum !== undefined && typeof checksum !== 'string') continue
    if (!Array.isArray(files) || !files.every((f): f is string => typeof f === 'string' && keptPath(f))) continue
    const folder = containedPath(root, dir)
    if (!folder) continue
    try {
      const texts = Object.fromEntries(files.map((file) => [file, readFileSync(join(folder, file), 'utf8')]))
      const skill = chatgptSkill(id, version, texts, { name, description })
      if (skill) entries.set(id, { id, version, ...(checksum && { checksum }), name, description, dir, files, skill })
    } catch {
      // A file gone: the next read downloads it again.
    }
  }
  return { key, entries, ...(typeof manifest.readAt === 'number' && { readAt: manifest.readAt }) }
}

/** Writes the copy's list, then removes the folders of skills and versions it no longer has. */
function saveCopy(root: string, copy: Copy) {
  const skills = [...copy.entries.values()].map(({ skill: _, ...entry }) => entry)
  writeJsonAtomic(join(root, MANIFEST), { readAt: copy.readAt, skills })
  const kept = new Map([...copy.entries.values()].map((e) => [safeName(e.id), e.dir]))
  for (const name of readdirSync(root)) {
    if (name === MANIFEST) continue
    const dir = kept.get(name)
    if (!dir) rmSync(join(root, name), { recursive: true, force: true })
    else for (const version of readdirSync(join(root, name))) if (`${name}/${version}` !== dir) rmSync(join(root, name, version), { recursive: true, force: true })
  }
}

/** The account last read, as `rememberAccount` kept it; undefined for none or anything else. */
function lastAccount(folder: string): string | undefined {
  try {
    const key = readFileSync(join(folder, LAST_ACCOUNT), 'utf8').trim()
    return ACCOUNT_KEY.test(key) ? key : undefined
  } catch {
    return undefined
  }
}

/** Keeps the account being read for the next launch (`key` undefined: none, signed out). */
function rememberAccount(folder: string, key: string | undefined) {
  try {
    if (!key) rmSync(join(folder, LAST_ACCOUNT), { force: true })
    else if (lastAccount(folder) !== key) {
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, LAST_ACCOUNT), key)
    }
  } catch {
    // Not kept: the next launch waits for Codex's status, as on a first one.
  }
}

export function createChatgptSkills(host: ChatgptSkillsHost): ChatgptSkills {
  /**
   * Until Codex's status is first looked at (`check()`), no sign-in means "not known yet": chats get the last account's
   * copy on disk, Settings its time. After, no sign-in is signed out.
   */
  let looked = false
  const last = lastAccount(host.folder)
  const remembered = last ? loadCopy(join(host.folder, last), last) : undefined
  let copy: Copy | undefined = remembered?.entries.size && remembered.readAt !== undefined ? remembered : undefined
  /** `copy` is the remembered one, not yet confirmed by a sign-in (which reads it again). */
  let unconfirmed = !!copy
  let status: ChatgptSkillsStatus = copy?.readAt !== undefined ? { state: 'read', readAt: copy.readAt } : { state: 'signed-out' }
  let reading: { key: string; done: Promise<void>; stop: AbortController } | undefined
  let failedAt: number | undefined
  /** What was last told, so a look that changed nothing tells nothing. */
  let told: string | undefined

  // A signed-out look drops the copy, so a copy is there only for an account (or the remembered one before the first look).
  const skills = (): AppSkill[] => (copy ? [...copy.entries.values()].map((e) => e.skill) : [])
  const view = (): ChatgptSkillsView => ({ status, skills: skills() })

  function publish(next: ChatgptSkillsStatus) {
    status = next
    const now = JSON.stringify([status, [...(copy?.entries.values() ?? [])].map((e) => [e.id, e.version, e.checksum, e.skill.name])])
    if (now === told) return
    told = now
    host.changed(view())
  }

  const withReadAt = (readAt: number | undefined) => (readAt === undefined ? {} : { readAt })

  function check(): string | undefined {
    const signIn = host.signIn()
    if (!signIn) {
      // Codex not known yet: the remembered copy stays.
      if (!looked) return undefined
      reading?.stop.abort()
      reading = copy = failedAt = undefined
      unconfirmed = false
      rememberAccount(host.folder, undefined)
      publish({ state: 'signed-out' })
      return undefined
    }
    const key = accountKey(signIn.accountId)
    if (copy?.key !== key || unconfirmed) {
      // Another account or workspace (or the first look since launch): its copy on disk at once, then a read.
      reading?.stop.abort()
      reading = failedAt = undefined
      if (copy?.key !== key) copy = loadCopy(join(host.folder, key), key)
      unconfirmed = false
      rememberAccount(host.folder, key)
      void start(key)
    }
    return key
  }

  const stale = () => {
    const now = host.now()
    if (failedAt !== undefined && now - failedAt < RETRY_MS) return false
    return copy?.readAt === undefined || now - copy.readAt >= STALE_MS
  }

  function start(key: string): Promise<void> {
    if (reading?.key === key) return reading.done
    const stop = new AbortController()
    const mine = { key, stop, done: read(key, stop.signal).finally(() => reading === mine && (reading = undefined)) }
    reading = mine
    return mine.done
  }

  async function read(key: string, signal: AbortSignal): Promise<void> {
    publish({ state: 'reading', ...withReadAt(copy?.readAt) })
    try {
      const { next, downloaded } = await fetchCopy(key, signal)
      if (signal.aborted || copy?.key !== key) return
      copy = next
      failedAt = undefined
      publish({ state: 'read', readAt: next.readAt! })
      host.track('chatgpt_skills_read', { outcome: 'read', skills: next.entries.size, downloaded })
    } catch (err) {
      if (signal.aborted || copy?.key !== key) return
      failedAt = host.now()
      console.warn('The ChatGPT skills could not be read:', failureKind(err))
      publish({ state: 'failed', ...withReadAt(copy.readAt) })
      host.track('chatgpt_skills_read', { outcome: 'failed', skills: copy.entries.size, downloaded: 0 })
    }
  }

  async function fetchCopy(key: string, signal: AbortSignal): Promise<{ next: Copy; downloaded: number }> {
    let signIn = host.signIn()
    if (!signIn || accountKey(signIn.accountId) !== key) throw new ReadFailure('signed-out')
    /** Codex's one refresh of this read, shared by every call a 401 stopped (the downloads run side by side). */
    let refreshing: Promise<ChatgptSignIn> | undefined
    const refreshOnce = async (): Promise<ChatgptSignIn> => {
      await host.refreshSignIn()
      const next = host.signIn()
      if (!next || accountKey(next.accountId) !== key) throw new ReadFailure('signed-out')
      return next
    }
    /** A call with the sign-in; on a 401 it waits for the read's one refresh of the token by Codex, then is made once again. */
    const request = async (url: string, init: RequestInit & { headers: Record<string, string> }): Promise<Response> => {
      for (let retried = false; ; retried = true) {
        const headers = { ...init.headers, Authorization: `Bearer ${signIn!.accessToken}`, 'ChatGPT-Account-Id': signIn!.accountId }
        // ChatGPT's API never redirects: one would take the sign-in's headers elsewhere.
        const response = await host.fetch(url, { ...init, headers, redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) })
        if (response.status !== 401 || retried) return response
        await response.body?.cancel()
        refreshing ??= refreshOnce()
        signIn = await refreshing
      }
    }

    const listing = await request(LIST_URL, { headers: { Accept: 'application/json' } })
    if (!listing.ok) throw new ReadFailure(`HTTP ${listing.status}`)
    const listed = parseSkillList(await listing.json().catch(() => undefined))
    if (!listed) throw new ReadFailure('unknown shape')

    const root = join(host.folder, key)
    const entries = new Map<string, Entry>()
    let downloaded = 0
    for (const skill of listed) {
      const known = copy?.entries.get(skill.id)
      if (known && known.version === skill.version && known.checksum === skill.checksum) {
        entries.set(skill.id, known)
        continue
      }
      const entry = await download(skill)
      if (signal.aborted) throw new ReadFailure('stopped')
      if (entry) {
        entries.set(skill.id, entry)
        downloaded++
      }
    }
    const next: Copy = { key, readAt: host.now(), entries }
    mkdirSync(root, { recursive: true })
    saveCopy(root, next)
    return { next, downloaded }

    /** A skill's text files, written into `<skill>/<version>/` of the account's folder; undefined when it has no usable SKILL.md. */
    async function download(listed: ListedSkill): Promise<Entry | undefined> {
      if (!('SKILL.md' in listed.files)) return undefined
      let budget = MAX_SKILL_BYTES
      // Two paths one file on a disk that ignores case: the first only.
      const paths = withoutCaseTwins(['SKILL.md', ...Object.keys(listed.files).filter((p) => p !== 'SKILL.md' && keptPath(p)).sort()]).filter((path) => {
        const size = listed.files[path]!
        if (size > MAX_FILE_BYTES || size > budget) return false
        budget -= size
        return true
      })
      if (paths[0] !== 'SKILL.md') return undefined
      const texts = await mapLimit(paths, PARALLEL, async (path) => {
        const response = await request(`${API}/${encodeURIComponent(listed.id)}/files/download`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/octet-stream' },
          body: JSON.stringify({ path })
        })
        // Listed, then gone: the skill has one file less.
        if (response.status === 404) {
          await response.body?.cancel()
          return undefined
        }
        if (!response.ok) throw new ReadFailure(`HTTP ${response.status}`)
        const bytes = await bytesOf(response, MAX_FILE_BYTES)
        return bytes && textOf(bytes)
      })
      const files: Record<string, string> = {}
      paths.forEach((path, i) => texts[i] !== undefined && (files[path] = texts[i]))
      const skill = chatgptSkill(listed.id, listed.version, files, listed)
      if (!skill) return undefined
      const dir = `${safeName(listed.id)}/${safeName(listed.version)}`
      const folder = join(root, dir)
      const partial = join(root, safeName(listed.id), `.partial-${randomUUID()}`)
      try {
        for (const [path, text] of Object.entries(files)) {
          const file = containedPath(partial, path)
          if (!file) continue
          mkdirSync(dirname(file), { recursive: true })
          writeFileSync(file, text)
        }
        rmSync(folder, { recursive: true, force: true })
        renameSync(partial, folder)
      } catch {
        // Files that cannot all be written (`refs` and `refs/a.md`): the skill is left out, as one without a usable SKILL.md.
        return undefined
      } finally {
        rmSync(partial, { recursive: true, force: true })
      }
      return { id: listed.id, version: listed.version, ...(listed.checksum && { checksum: listed.checksum }), name: listed.name, description: listed.description, dir, files: Object.keys(files), skill }
    }
  }

  return {
    view,
    skills,
    check() {
      looked = true
      check()
    },
    list() {
      const key = check()
      if (key && !reading && stale()) void start(key)
      return view()
    },
    async refresh() {
      const key = check()
      if (!key) return
      failedAt = undefined
      await start(key)
    },
    chatStarting() {
      const key = check()
      if (key && !reading && stale()) void start(key)
    }
  }
}

/** Main's side of `window.api.chatgptSkills`. */
export function chatgptSkillsHandlers(skills: ChatgptSkills): Handlers<ChatgptSkillsCalls> {
  return {
    list: async () => skills.list(),
    refresh: () => skills.refresh()
  }
}
