import { CURRENT_NAMES, LEGACY_NAMES } from '../../../shared/core/legacy-names'

/**
 * The window's localStorage keys had the app's old name as their prefix (`<old>:sidebar-open`, an app's view state…).
 * Each one is copied under `renshi:` once, unless a value is there already, and the old key is removed, so the
 * layouts and choices saved before the rename stay. The window's origin is the same before and after (`file://` in a
 * build, the dev server's in `pnpm dev`) and its storage moved with the data folder. Imported first in `main.tsx`,
 * before any module reads a pref. A no-op once done; storage that is unavailable is left alone.
 */
export function renameLegacyStorageKeys(storage: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>): number {
  const from = `${LEGACY_NAMES.slug}:`
  const to = `${CURRENT_NAMES.slug}:`
  let moved = 0
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(from)) keys.push(key)
    }
    for (const key of keys) {
      const value = storage.getItem(key)
      const target = to + key.slice(from.length)
      if (value !== null && storage.getItem(target) === null) {
        storage.setItem(target, value)
        moved++
      }
      storage.removeItem(key)
    }
  } catch {
    /* storage unavailable or full: what is left moves at the next launch */
  }
  return moved
}

if (typeof localStorage !== 'undefined') renameLegacyStorageKeys(localStorage)
