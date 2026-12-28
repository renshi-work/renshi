import { setTimeout as wait } from 'node:timers/promises'
import { olderThan, versionNumber } from '../../../../main/platform'
import { errorMessage } from '../../../../shared/core/errors'
import { connectionDef, providerUsable, type CodexWorkspace, type CodexWorkspaces, type ProviderStatus } from '../../shared'
import { refreshCatalog } from '../catalog'
import { agentsHost } from '../host'
import { onProviderStatuses, providerStatuses } from '../status'
import { codexAccount, codexChatgptTokens, codexWorkspace, noteCodexWorkspace, type CodexChatgptTokens } from './account'
import { openCodexAppServer, type CodexAppServer } from './app-server'
import { holdCodexTurns, holdWhenIdle } from './turns'

/**
 * The ChatGPT workspaces the Codex account belongs to, and the switch from one to another: Codex's own
 * (`accountSession/list` and `accountSession/switch` of its app-server). Codex keeps the choice in its sign-in, which
 * the terminal's Codex shares.
 */

/** The first Codex whose app-server lists and switches workspaces. */
const FIRST_VERSION = '0.166.0'

const STALE_MS = 60 * 60_000
/** A read that failed is not tried again by itself before this long. */
const RETRY_MS = 60_000
/** Codex gives OpenAI 30 s for the list. */
const LIST_TIMEOUT_MS = 40_000
/** A switch is up to four such calls. */
const SWITCH_TIMEOUT_MS = 120_000
const SIGN_IN_TIMEOUT_MS = 10 * 60_000
/** How long a finished switch waits for the agent's status and models to be the new workspace's. */
const SETTLE_MS = 15_000
/** Codex's own refresh of its token: one call to OpenAI. */
const REFRESH_TIMEOUT_MS = 30_000

/** What `accountSession/list` answers (Codex 0.175's protocol), the parts read here. */
interface Sessions {
  activeSessionId?: string | null
  sessions?: Array<{
    sessionId: string
    selectedWorkspaceAccountId?: string | null
    workspaces?: Array<{ accountId: string; name?: string | null; kind?: 'personal' | 'workspace' | null }>
  }>
}
/** What `accountSession/switch` answers: switched, or the workspace wants a sign-in of its own (SSO) in the browser. */
type Switched = Sessions & { loginId?: string; authUrl?: string }

const NONE: CodexWorkspaces = { workspaces: [] }

let state: CodexWorkspaces = NONE
/** The installed Codex, while it is usable on its own sign-in. */
let agent: { path: string; version: string } | undefined
/** What the list in `state` was read for (`Read.key`) and when. In memory only: it names the account. */
let read: { key: string; email?: string; at: number; failed: boolean } | undefined
let reading: { key: string; done: Promise<void>; stop: AbortController } | undefined
/** The switch under way: what Cancel stops, and the page of the workspace's own sign-in. */
let switching: { stop: AbortController; signInUrl?: string } | undefined

/** The account's workspaces as known now (in memory, never waits). */
export const codexWorkspaces = (): CodexWorkspaces => state

/** Follows Codex's status (once, after `configureAgents`). */
export function startCodexWorkspaces() {
  state = NONE
  agent = read = undefined
  onProviderStatuses(noteStatuses)
}

function publish(next: CodexWorkspaces) {
  // Codex got there in the end, or by another way: nothing failed.
  if (next.failed && next.failed.to === next.current) next = { ...next, failed: undefined }
  if (JSON.stringify(next) === JSON.stringify(state)) return
  state = next
  agentsHost().codexWorkspacesChanged(state)
}

const signInListeners = new Set<() => void>()

/** Calls `listener` each time Codex's status was looked at, once `codexChatgptSignIn` tells what it is on (features/skills' ChatGPT skills). */
export function onCodexSignIn(listener: () => void) {
  signInListeners.add(listener)
}

function noteStatuses(statuses: ProviderStatus[]) {
  const status = statuses.find((s) => s.id === 'codex')
  const usable = status?.path && providerUsable(statuses, 'codex') && connectionDef('codex', status.connection).kind === 'cli'
  agent = usable ? { path: status.path!, version: versionNumber(status.version ?? '') ?? '' } : undefined
  void refreshCodexWorkspaces()
  for (const listener of signInListeners) listener()
}

/**
 * Codex's own ChatGPT sign-in while Codex is usable on it (kind `cli`), read again at each call: undefined on an API key,
 * a provider's connection, a sign-in kept in the keyring, or while Codex is not known to be ready. Never logged.
 */
export function codexChatgptSignIn(): CodexChatgptTokens | undefined {
  return agent ? codexChatgptTokens() : undefined
}

/**
 * Has Codex refresh its expired ChatGPT token (`account/read` with `refreshToken` on a short app-server), which Codex
 * writes to its sign-in: Renshi never does. Rejects when Codex is not ready on it or could not.
 */
export async function refreshCodexSignIn(): Promise<void> {
  if (!agent) throw new Error('Codex is not ready on its own sign-in.')
  const server = await openCodexAppServer(agent.path, AbortSignal.timeout(REFRESH_TIMEOUT_MS + 20_000))
  try {
    await server.request('account/read', { refreshToken: true }, REFRESH_TIMEOUT_MS)
  } finally {
    server.close()
  }
}

/** An error's kind only: Codex's own message may name the account. */
const errorKind = (err: unknown) => (err instanceof Error ? ((err as NodeJS.ErrnoException).code ?? err.name) : 'unknown error')

const readKey = (codex: { path: string; version: string }) => {
  const { email, workspace } = codexAccount()
  return JSON.stringify([codex.path, codex.version, email, workspace])
}

/**
 * Asks Codex for the account's workspaces when the account or Codex changed (also in a terminal) or the list is old, or
 * whatever its age (`force`). Never rejects; a failed read keeps the last list of the same account.
 */
export async function refreshCodexWorkspaces(force = false): Promise<void> {
  // The switch ends with a look of its own.
  if (switching) return
  const account = codexAccount()
  if (!agent || account.auth === 'API key') {
    reading?.stop.abort()
    read = undefined
    noteCodexWorkspace(undefined)
    return publish(NONE)
  }
  if (olderThan(agent.version, FIRST_VERSION)) return publish({ workspaces: [], needsVersion: FIRST_VERSION })
  const key = readKey(agent)
  if (read && read.email !== account.email) {
    // Someone else's workspaces.
    read = undefined
    publish(NONE)
  } else if (account.workspace && state.workspaces.some((w) => w.id === account.workspace)) {
    publish({ ...state, current: account.workspace })
  }
  if (force && state.failed) publish({ ...state, failed: undefined })
  if (reading?.key === key) return reading.done
  if (!force && read?.key === key && Date.now() - read.at < (read.failed ? RETRY_MS : STALE_MS)) return
  reading?.stop.abort()
  const stop = new AbortController()
  const mine = { key, stop, done: ask(agent, key, stop.signal).finally(() => reading === mine && (reading = undefined)) }
  reading = mine
  return mine.done
}

async function ask(codex: { path: string; version: string }, key: string, signal: AbortSignal): Promise<void> {
  const { email } = codexAccount()
  let server: CodexAppServer | undefined
  try {
    server = await openCodexAppServer(codex.path, signal)
    const session = activeSession(await server.request<Sessions>('accountSession/list', { refreshWorkspaceMetadata: true }, LIST_TIMEOUT_MS))
    // The account changed while Codex answered: the next look asks again.
    if (signal.aborted || readKey(codex) !== key) return
    read = { key, email, at: Date.now(), failed: false }
    const current = session?.selectedWorkspaceAccountId ?? undefined
    noteCodexWorkspace(current)
    publish({ ...state, needsVersion: undefined, current, workspaces: named(session?.workspaces ?? []) })
  } catch (err) {
    if (signal.aborted) return
    read = { key, email, at: Date.now(), failed: true }
    console.warn('Codex did not list its workspaces:', errorKind(err))
  } finally {
    server?.close()
  }
}

const activeSession = (answer: Sessions) => answer.sessions?.find((s) => s.sessionId === answer.activeSessionId)

/** The workspaces with a name each: ChatGPT gives the personal one none, and an organization's may be missing. */
function named(workspaces: NonNullable<NonNullable<Sessions['sessions']>[number]['workspaces']>): CodexWorkspace[] {
  return workspaces.map(({ accountId, name, kind }) => ({
    id: accountId,
    name: name?.trim() || (kind === 'personal' ? 'Personal' : `Workspace ${accountId.slice(0, 8)}`)
  }))
}

/**
 * Switches Codex to another of the account's workspaces, for every chat and the terminal: once the running turns ended,
 * with new ones held until it is done. Returns at once: each step is on `CodexWorkspaces.change`, a failure on `failed`.
 */
export function switchCodexWorkspace(id: string): void {
  if (!agent || switching || id === state.current || !state.workspaces.some((w) => w.id === id)) return
  reading?.stop.abort()
  const mine = { stop: new AbortController() }
  switching = mine
  void change(agent.path, id, mine).finally(() => {
    switching = undefined
    publish({ ...state, change: undefined })
    // What Codex is on now, even after a Cancel that came too late.
    void refreshCodexWorkspaces()
  })
}

async function change(path: string, to: string, mine: NonNullable<typeof switching>): Promise<void> {
  const { signal } = mine.stop
  let release = () => {}
  let server: CodexAppServer | undefined
  try {
    release = await holdWhenIdle(signal, (turns) => publish({ ...state, failed: undefined, change: turns ? { to, step: 'waiting', turns } : { to, step: 'switching' } }))
    server = await openCodexAppServer(path, signal)
    const { activeSessionId } = await server.request<Sessions>('accountSession/list', {}, LIST_TIMEOUT_MS)
    if (!activeSessionId) throw new Error('Codex is not signed in with ChatGPT.')
    const answer = await server.request<Switched>('accountSession/switch', { sessionId: activeSessionId, accountId: to, allowBrowserLogin: true }, SWITCH_TIMEOUT_MS)
    if (answer.loginId && answer.authUrl) {
      // It can take minutes: the chats go on in the workspace they are in.
      release()
      mine.signInUrl = answer.authUrl
      publish({ ...state, change: { to, step: 'sign-in' } })
      openCodexSignIn().catch((err: unknown) => console.warn('Could not open the browser for Codex’s sign-in:', errorKind(err)))
      const { loginId } = answer
      const done = await server.notification<{ loginId?: string; success?: boolean; error?: string | null }>('account/login/completed', (p) => p.loginId === loginId, SIGN_IN_TIMEOUT_MS)
      if (!done.success) throw new Error(done.error || 'The sign-in was not finished.')
      mine.signInUrl = undefined
      release = holdCodexTurns()
      publish({ ...state, change: { to, step: 'switching' } })
    }
    noteCodexWorkspace(to)
    // The models and the plan shown next are the new workspace's.
    await Promise.race([settle(), wait(SETTLE_MS, undefined, { ref: false })])
    publish({ ...state, current: to })
  } catch (err) {
    if (signal.aborted) return
    console.warn('Codex did not switch workspaces:', errorKind(err))
    publish({ ...state, current: codexWorkspace() ?? state.current, failed: { to, reason: errorMessage(err) } })
  } finally {
    server?.close()
    release()
  }
}

async function settle(): Promise<void> {
  try {
    agentsHost().statusesChanged(await providerStatuses(true))
    await refreshCatalog('codex')
  } catch (err) {
    console.warn('Could not look at Codex after its switch:', errorKind(err))
  }
}

/** Gives up a switch that waits for a turn or a sign-in. One that Codex is making goes on. */
export function cancelCodexWorkspaceSwitch(): void {
  if (state.change && state.change.step !== 'switching') switching?.stop.abort()
}

/** Opens the page where the user signs in to the workspace (again). */
export async function openCodexSignIn(): Promise<void> {
  const url = switching?.signInUrl
  if (!url) return
  if (new URL(url).protocol !== 'https:') throw new Error('Codex gave a sign-in address that is not a web page.')
  await agentsHost().openExternal(url)
}
