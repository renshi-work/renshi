import { join } from 'node:path'
import { app, safeStorage } from 'electron'
import { isLinux, isRecord, readJson, writeJsonAtomic } from '../platform'

/**
 * Why secrets cannot be stored safely right now, or null when they can. On Linux without a
 * keyring (GNOME Keyring / KWallet), Electron falls back to its 'basic_text' backend, whose
 * key is hard-coded: secrets would be as good as plain text, so they are refused instead.
 */
function storageProblem(): string | null {
  if (!safeStorage.isEncryptionAvailable()) return 'The system keychain is not available, so the secret cannot be stored safely.'
  if (isLinux && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    return 'No system keyring found. Install GNOME Keyring or KWallet (and sign in to your desktop session so it is unlocked), then restart the app to store secrets.'
  }
  return null
}

/** id → the secret, encrypted and base64. */
const isSecrets = (value: unknown) => isRecord(value) && Object.values(value).every((v) => typeof v === 'string')

/**
 * Tokens and API keys, encrypted with the OS keychain (safeStorage) and kept apart from
 * settings.json, which the user may open, copy or share. One JSON file per store.
 */
export function secretStore(fileName: string) {
  const file = () => join(app.getPath('userData'), fileName)
  let cache: Record<string, string> | null = null
  // The ids this keychain cannot decrypt, worked out once per version of the file.
  let unreadable: string[] | null = null
  const listeners = new Set<() => void>()

  function load(): Record<string, string> {
    cache ??= readJson<Record<string, string>>(file(), { fallback: {}, guard: isSecrets })
    return cache
  }

  function save(secrets: Record<string, string>) {
    writeJsonAtomic(file(), secrets, { space: 2, mode: 0o600 })
    cache = secrets
    unreadable = null
    for (const listener of listeners) listener()
  }

  function decrypt(encrypted: string): string | undefined {
    try {
      return safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
    } catch {
      return undefined
    }
  }

  return {
    get(id: string): string | undefined {
      const encrypted = load()[id]
      // Encrypted by another keychain (a copied data folder, the app's old name): as good as missing.
      return encrypted ? decrypt(encrypted) : undefined
    },
    /**
     * The saved ids this keychain cannot decrypt: saved under another keychain key (the app's old name on macOS and
     * Linux, a copied data folder). Settings asks for them again ("Enter again").
     */
    unreadable(): string[] {
      // No keychain right now (locked, not up yet): nothing can be told apart, and that is not remembered.
      if (unreadable === null && !safeStorage.isEncryptionAvailable()) return []
      unreadable ??= Object.entries(load())
        .filter(([, encrypted]) => decrypt(encrypted) === undefined)
        .map(([id]) => id)
      return unreadable
    },
    /** A saved secret as stored (base64 of safeStorage's bytes), for a key brought over from another keychain. */
    encrypted: (id: string): string | undefined => load()[id],
    /** Called after every save (a secret set, removed or pruned). */
    onChange(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    has: (id: string) => !!load()[id],
    ids: () => Object.keys(load()),
    set(id: string, secret: string | null) {
      const { [id]: _old, ...rest } = load()
      const value = secret?.trim()
      if (!value) return save(rest)
      const problem = storageProblem()
      if (problem) throw new Error(problem)
      save({ ...rest, [id]: safeStorage.encryptString(value).toString('base64') })
    },
    /** Forgets every secret whose id is not kept. */
    prune(keep: (id: string) => boolean) {
      const secrets = load()
      const kept = Object.fromEntries(Object.entries(secrets).filter(([id]) => keep(id)))
      if (Object.keys(kept).length !== Object.keys(secrets).length) save(kept)
    }
  }
}
