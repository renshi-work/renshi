import { homedir } from 'node:os'
import { join } from 'node:path'
import type { CodexAppServer } from '../../agents/main'
import { parseInstalled, withIcons, type InstalledPlugin } from './installed'

/** What reading Codex's plugins needs from the app (`configureCodexPlugins`, in the composition root). */
export interface CodexPluginsHost {
  /** A short `codex app-server` with a chat's env, as its turns run (`openChatCodexAppServer`). */
  open(env: Record<string, string>, signal: AbortSignal): Promise<CodexAppServer>
  /** Codex's connection, its ChatGPT workspace included (`connectionFingerprint('codex')`): a switch reads the list again. */
  fingerprint(): string
  now?(): number
}

/** Codex's plugins with their files, for the "/" menu and the "@" menu: `unreadable` sends the "/" menu to the config.toml scan. */
export type InstalledPlugins = { status: 'ready'; plugins: InstalledPlugin[] } | { status: 'unreadable' }

/** One list per `CODEX_HOME`, kept this long (a failed read too: an older Codex stays older). */
export const LIST_TTL_MS = 60_000
/** Starting Codex and its answer: past this, unreadable. */
export const LIST_TIMEOUT_MS = 5_000

let host: CodexPluginsHost | undefined
const lists = new Map<string, { at: number; fingerprint: string; list: Promise<InstalledPlugins> }>()

/** Wires the reads to the real Codex; until then (tests of other modules) every list is unreadable. */
export function configureCodexPlugins(next: CodexPluginsHost | undefined): void {
  host = next
  lists.clear()
}

/** The Codex home a chat's env points at: `CODEX_HOME`, else `~/.codex`. */
export const codexHomeOf = (env: Record<string, string>): string => env.CODEX_HOME || join(homedir(), '.codex')

async function read(on: CodexPluginsHost, env: Record<string, string>, codexHome: string): Promise<InstalledPlugins> {
  const stop = new AbortController()
  const timer = setTimeout(() => stop.abort(), LIST_TIMEOUT_MS)
  let server: CodexAppServer | undefined
  try {
    server = await on.open(env, stop.signal)
    const answer = await server.request<unknown>('plugin/installed', {}, LIST_TIMEOUT_MS)
    const plugins = parseInstalled(answer, codexHome)
    return plugins ? { status: 'ready', plugins: await withIcons(plugins) } : { status: 'unreadable' }
  } catch {
    // An older Codex (METHOD_NOT_FOUND), none installed, a failure or too slow: Codex's own words are not kept.
    return { status: 'unreadable' }
  } finally {
    clearTimeout(timer)
    server?.close()
  }
}

/**
 * The plugins the Codex of a chat's env has installed and switched on (`plugin/installed`), read at most once a
 * minute per `CODEX_HOME` and again after a Codex workspace switch.
 */
export function installedCodexPlugins(env: Record<string, string>): Promise<InstalledPlugins> {
  const on = host
  if (!on) return Promise.resolve({ status: 'unreadable' })
  const codexHome = codexHomeOf(env)
  const now = on.now?.() ?? Date.now()
  const fingerprint = on.fingerprint()
  const kept = lists.get(codexHome)
  if (kept && kept.fingerprint === fingerprint && now - kept.at < LIST_TTL_MS) return kept.list
  const list = read(on, env, codexHome)
  lists.set(codexHome, { at: now, fingerprint, list })
  return list
}
