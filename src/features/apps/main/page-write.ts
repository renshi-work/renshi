import type { WriteRequest } from '@renshi/app-sdk'
import type { ProviderId } from '../../../shared/core/agents'
import { settingValues, writingAgentOf, type AppManifest, type AppSource, type AppsSettingsPart, type WriteOutcome } from '../shared'
import { writeRequestSchema } from '../shared/frame'

/**
 * A page's writing help (`write` of `@renshi/app`, SDK 1.6), main's side: only for an app whose manifest says `write`,
 * under `shared/frame.ts`'s limits, with the agent its `renshi.writingAgent` names. The writing itself is the agents'
 * (`AppsHost.write`): apps never import them. Each write is named by the window (`write`), canceled by that name.
 */

/** At most this many writes at once, every page together. */
export const WRITES_AT_ONCE = 4
/** And this many of one page (a write's name is `<page>:<id>`): one page cannot take them all. */
export const WRITES_PER_PAGE = 2

/** The page a write's name is of: all before its last `:`. */
const pageOf = (write: string) => write.slice(0, write.lastIndexOf(':'))

export interface PageWriteHost {
  manifest(source: AppSource): Pick<AppManifest, 'name' | 'write'>
  settings(): Pick<AppsSettingsPart, 'apps' | 'appPreviews'>
  write(request: WriteRequest, options: { provider?: ProviderId; source: string; signal: AbortSignal; onText(html: string): void }): Promise<WriteOutcome>
  /** The answer so far (the contract's `writeText` event). */
  writeText(event: { write: string; text: string }): void
}

const running = new Map<string, AbortController>()

/** Writes what a page of `source` asks; the answer so far goes out as `writeText` events named `write`. Never throws. */
export async function writeForPage(host: PageWriteHost, source: AppSource, request: WriteRequest, write: string): Promise<WriteOutcome> {
  const manifest = host.manifest(source)
  if (!manifest.write) return { ok: false, code: 'not-allowed', message: `${manifest.name} does not ask for writing help ("write": true in its manifest).` }
  const parsed = writeRequestSchema.safeParse(request)
  if (!parsed.success) {
    const long = parsed.error.issues.some((issue) => issue.code === 'too_big' || (issue.code === 'custom' && /over/.test(issue.message)))
    return long ? { ok: false, code: 'too-long', message: 'There is too much text to write from.' } : { ok: false, code: 'failed', message: 'Say what to write.' }
  }
  if (running.has(write)) return { ok: false, code: 'failed', message: 'This write is already running.' }
  if (running.size >= WRITES_AT_ONCE) return { ok: false, code: 'failed', message: 'Too many writes at once: wait for one to end.' }
  const page = pageOf(write)
  if ([...running.keys()].filter((name) => pageOf(name) === page).length >= WRITES_PER_PAGE) {
    return { ok: false, code: 'failed', message: 'This page is already writing: wait for it to end.' }
  }
  const abort = new AbortController()
  running.set(write, abort)
  try {
    return await host.write(parsed.data, {
      provider: writingAgentOf(settingValues(host.settings(), source)),
      source: manifest.name,
      signal: abort.signal,
      onText: (text) => !abort.signal.aborted && host.writeText({ write, text })
    })
  } finally {
    running.delete(write)
  }
}

/** That write is no longer wanted (its page canceled it, or closed). */
export function cancelWrite(write: string) {
  running.get(write)?.abort()
}
