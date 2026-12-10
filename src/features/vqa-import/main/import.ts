import type { ProviderId } from '../../../shared/core/agents'
import type { BringOverResult, FirstLaunch, ImportSystem, LeftKey, UnreadableKeys } from '../shared'
import { decryptMacValue, oscryptKey } from './oscrypt'

/** vQA's safeStorage key on macOS: the keychain item Electron made under the app's old name. */
export const VQA_KEYCHAIN = { service: 'vQA Safe Storage', account: 'vQA Key' } as const

/** A keychain store of the app (core's `secretStore`): the agents' or the apps' keys. */
export interface ImportStore {
  /** The saved ids this keychain cannot decrypt. */
  unreadable(): string[]
  /** A saved value as stored (base64 of safeStorage's bytes). */
  encrypted(id: string): string | undefined
  /** Saves a secret, encrypted with Renshi's own keychain. */
  set(id: string, secret: string): void
  /** Called after every save. */
  onChange(listener: () => void): () => void
}

/** What the feature needs from the app: given once by core (`createVqaImport` in src/main/index.ts). */
export interface VqaImportHost {
  system: ImportSystem
  /**
   * Whether this launch can follow vQA's: the app is no longer named vQA and runs on its default data folder (never a
   * throwaway one given with --user-data-dir, as `pnpm smoke`'s).
   */
  eligible: boolean
  stores: { agents: ImportStore; apps: ImportStore }
  /**
   * Whether a saved key still applies: an agent's secret of its connection in use, an app's key its current manifest
   * names. An unreadable key that no longer applies is left as it is, uncounted (never deleted).
   */
  inUse: { agents(id: string): boolean; apps(id: string): boolean }
  /** Called when what applies may have changed (a settings change: a connection switched, an app updated or removed). */
  onInUseChange(listener: () => void): void
  /** An agent's name ("Claude Code") by its id; undefined for an id that is no agent's. */
  agentName(provider: string): string | undefined
  /** An app key holder's name ("Linear · Globex"). */
  holderName(holderId: string): string
  /** Whether the screen was already shown, and remembering that it was. */
  shown: { read(): boolean; write(): void }
  /** Whether vQA's keychain item is there (read without asking the user). */
  hasOldKeychainItem(): Promise<boolean>
  /** vQA's keychain password: macOS asks the user. Null when refused or missing. */
  oldKeychainPassword(): Promise<string | null>
  /** Whether the old vQA app is still installed. */
  hasOldApp(): boolean
  /** Removes it (Trash on macOS, its uninstaller on Windows); false when that failed. */
  removeOldApp(): Promise<boolean>
  /** The unreadable keys changed. */
  changed(keys: UnreadableKeys): void
  /** A usage event: counts and flags only. */
  track(event: string, properties: Record<string, string | number | boolean | undefined>): void
}

/** A store's unreadable keys that still apply. */
const pending = (host: VqaImportHost, store: 'agents' | 'apps') => host.stores[store].unreadable().filter((id) => host.inUse[store](id))

/** Where each unreadable key is entered again: the agents' first (`provider:connection:field`), then the apps' (`<holder>:<NAME>`). */
function leftKeys(host: VqaImportHost): LeftKey[] {
  const agents = pending(host, 'agents').flatMap((id): LeftKey[] => {
    const provider = id.slice(0, id.indexOf(':'))
    const name = host.agentName(provider)
    return name ? [{ kind: 'agent', provider: provider as ProviderId, name }] : []
  })
  const apps = pending(host, 'apps').map((id): LeftKey => {
    const holderId = id.slice(0, id.lastIndexOf(':'))
    return { kind: 'app', holderId, name: host.holderName(holderId) }
  })
  return [...agents, ...apps]
}

export type VqaImport = ReturnType<typeof createVqaImport>

/**
 * The first launch after the rename: which keys Renshi cannot read, bringing them over from vQA's keychain item on
 * macOS (only when the user asks: macOS prompts), the old app, and the screen shown once.
 */
export function createVqaImport(host: VqaImportHost) {
  let state: Promise<FirstLaunch> | null = null
  let itemThere: Promise<boolean> | null = null
  let bringing: Promise<BringOverResult> | null = null

  const canBringOver = async () => {
    if (host.system !== 'mac' || !host.eligible) return false
    itemThere ??= host.hasOldKeychainItem().catch(() => false)
    return itemThere
  }

  const unreadable = async (): Promise<UnreadableKeys> => {
    const agents = pending(host, 'agents')
    const apps = pending(host, 'apps')
    return { agents, apps, canBringOver: (agents.length > 0 || apps.length > 0) && (await canBringOver()) }
  }

  // Settings hear only of a change: a settings change that touches no key tells nothing.
  let told = ''
  const tell = () => {
    unreadable()
      .then((keys) => {
        const text = JSON.stringify(keys)
        if (text === told) return
        told = text
        host.changed(keys)
      })
      .catch((err: unknown) => console.warn('Unreadable keys:', err))
  }
  host.stores.agents.onChange(tell)
  host.stores.apps.onChange(tell)
  host.onInUseChange(tell)

  async function bringOver(): Promise<BringOverResult> {
    // Only on macOS, after vQA, with its keychain item there and a key to bring: else nothing to ask macOS for.
    const any = pending(host, 'agents').length > 0 || pending(host, 'apps').length > 0
    if (!any || !(await canBringOver())) return { outcome: 'done', brought: 0, left: [] }
    const password = await host.oldKeychainPassword()
    let brought = 0
    if (password) {
      const key = oscryptKey(password)
      for (const name of ['agents', 'apps'] as const) {
        const store = host.stores[name]
        for (const id of pending(host, name)) {
          const encrypted = store.encrypted(id)
          const text = encrypted && decryptMacValue(Buffer.from(encrypted, 'base64'), key)
          if (!text) continue
          try {
            store.set(id, text)
            brought++
          } catch (err) {
            // Renshi's own keychain refused it: the key stays to enter again.
            console.warn('Could not save a key brought over:', err)
          }
        }
      }
    }
    const left = leftKeys(host)
    const outcome = !left.length ? 'done' : brought === 0 ? 'failed' : 'partial'
    host.track('renshi_keys_brought_over', { outcome, brought, left: left.length, allowed: !!password })
    return { outcome, brought, left }
  }

  return {
    /** What the first launch has to do, worked out once per launch; remembered as shown at once, so it shows on one launch only. */
    firstLaunch(): Promise<FirstLaunch> {
      state ??= (async (): Promise<FirstLaunch> => {
        const first = host.eligible && !host.shown.read()
        // Not the first launch: nothing to work out, and macOS's keychain left alone.
        if (!first) return { show: false, system: host.system, keys: 0, left: [], canBringOver: false, oldApp: false }
        // Nothing to do is remembered too: a key unreadable later (a copied data folder) is not the rename's.
        host.shown.write()
        const left = leftKeys(host)
        const oldApp = host.hasOldApp()
        return {
          show: left.length > 0 || oldApp,
          system: host.system,
          keys: left.length,
          left,
          canBringOver: left.length > 0 && (await canBringOver()),
          oldApp
        }
      })()
      return state
    },
    /** Reads vQA's keychain item (macOS asks) and saves every key it decrypts again for Renshi. One at a time. */
    bringOver(): Promise<BringOverResult> {
      bringing ??= bringOver().finally(() => {
        bringing = null
      })
      return bringing
    },
    async removeOldApp(): Promise<boolean> {
      const removed = host.eligible && host.hasOldApp() ? await host.removeOldApp().catch(() => false) : false
      host.track('renshi_old_app_removed', { removed })
      return removed
    },
    finish() {
      if (state) state = state.then((s) => ({ ...s, show: false }))
    },
    unreadable
  }
}
