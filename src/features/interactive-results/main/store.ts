import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { errorMessage } from '../../../shared/core/errors'
import { writeFileAtomic } from '../../../main/platform'
import { LIMITS, type DeclaredSites, type ResultContent, type SavedCall } from '../shared'

/** What one session keeps of pages and results, all its chats together. */
export const SESSION_RESULTS_MAX_BYTES = 500 * 1024 * 1024

const FOLDER = 'tool-pages'
const HASH = /^[0-9a-f]{64}\.json$/

const hash = (text: string) => createHash('sha256').update(text).digest('hex')

/** A page as its server sent it, saved once however many calls show it. */
export interface SavedPage {
  html: string
  csp?: DeclaredSites
}

/** A saved call with the page it shows. */
export type StoredCall = SavedCall & SavedPage

type CallFile = SavedCall & { page: string }

/**
 * The pages MCP servers shipped for a session's calls and those calls' inputs and results, as files of its folder in
 * Renshi's data folder (`dir`, removed with the session), beside the tools' images: never in the transcript, which goes
 * to the window and Send feedback. A call's file is named by a hash of its id, so a branched chat, whose rows are copies,
 * shows the same; a page by a hash of itself, so one page is one file. Nothing here throws: a failed write is logged and
 * the call shows its row.
 */
export class ResultStore {
  constructor(private readonly dir: string) {}

  /** Keeps a call's page and input. False when it could not (too large, the session full, the disk). */
  savePage(callId: string, call: Omit<SavedCall, 'result' | 'height'>, page: SavedPage): boolean {
    const pageJson = JSON.stringify(page)
    if (page.html.length > LIMITS.pageBytes) return false
    const pageFile = `pages/${hash(pageJson)}.json`
    const callJson = JSON.stringify({ ...call, page: pageFile } satisfies CallFile)
    if (this.used() + pageJson.length + callJson.length > SESSION_RESULTS_MAX_BYTES) return false
    return this.write(pageFile, pageJson) && this.write(this.callFile(callId), callJson)
  }

  /** Keeps a call's result once it ended; one too large is not kept (the page is told nothing more). */
  saveResult(callId: string, result: ResultContent): boolean {
    const call = this.readCall(callId)
    if (!call) return false
    const json = JSON.stringify({ ...call, result } satisfies CallFile)
    if (json.length > LIMITS.resultSize || this.used() + json.length > SESSION_RESULTS_MAX_BYTES) return false
    return this.write(this.callFile(callId), json)
  }

  saveHeight(callId: string, height: number) {
    const call = this.readCall(callId)
    if (call && Number.isFinite(height) && height > 0 && call.height !== height) this.write(this.callFile(callId), JSON.stringify({ ...call, height: Math.round(height) }))
  }

  /** Its page's pictures expired: it is not shown again. */
  saveExpired(callId: string) {
    const call = this.readCall(callId)
    if (call && !call.expired) this.write(this.callFile(callId), JSON.stringify({ ...call, expired: true }))
  }

  /** A call as kept, its page with it; undefined when it, or its page, is not. */
  load(callId: string): StoredCall | undefined {
    const call = this.readCall(callId)
    const page = call && this.read<SavedPage>(call.page)
    if (!call || typeof page?.html !== 'string') return undefined
    const { page: _file, ...saved } = call
    return { ...saved, html: page.html, ...(page.csp && { csp: page.csp }) }
  }

  /** The call's saved part, without its page. */
  call(callId: string): SavedCall | undefined {
    const call = this.readCall(callId)
    if (!call) return undefined
    const { page: _file, ...saved } = call
    return saved
  }

  /** Removes the calls no row of `callIds` names (every chat of the session, closed ones too), then the pages no call shows. */
  sweep(callIds: Iterable<string>) {
    const named = new Set([...callIds].map((id) => `${hash(id)}.json`))
    for (const file of this.files('calls')) if (!named.has(file)) rmSync(join(this.dir, FOLDER, 'calls', file), { force: true })
    const shown = new Set(this.files('calls').flatMap((file) => this.read<CallFile>(`calls/${file}`)?.page ?? []))
    for (const file of this.files('pages')) if (!shown.has(`pages/${file}`)) rmSync(join(this.dir, FOLDER, 'pages', file), { force: true })
  }

  private callFile(callId: string) {
    return `calls/${hash(callId)}.json`
  }

  private readCall(callId: string): CallFile | undefined {
    const call = this.read<CallFile>(this.callFile(callId))
    return call && typeof call.server === 'string' && typeof call.uri === 'string' && typeof call.page === 'string' && /^pages\/[0-9a-f]{64}\.json$/.test(call.page)
      ? call
      : undefined
  }

  private read<T>(file: string): T | undefined {
    try {
      return JSON.parse(readFileSync(join(this.dir, FOLDER, file), 'utf8')) as T
    } catch {
      return undefined
    }
  }

  private write(file: string, json: string): boolean {
    try {
      writeFileAtomic(join(this.dir, FOLDER, file), json)
      return true
    } catch (err) {
      console.error("Could not keep a tool's page or result:", errorMessage(err))
      return false
    }
  }

  private files(kind: 'calls' | 'pages'): string[] {
    try {
      return readdirSync(join(this.dir, FOLDER, kind)).filter((name) => HASH.test(name))
    } catch {
      return []
    }
  }

  private used(): number {
    return (['calls', 'pages'] as const)
      .flatMap((kind) => this.files(kind).map((file) => statSync(join(this.dir, FOLDER, kind, file), { throwIfNoEntry: false })?.size ?? 0))
      .reduce((a, b) => a + b, 0)
  }
}
