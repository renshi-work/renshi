import { createHmac } from 'node:crypto'

/**
 * What usage events say instead of an id that could tell which thing it is (a profile's: a starter's is the same on
 * every install): a hash of it under `key`, a random key kept on this computer and never sent. The same id gives the
 * same value on this install, so reports can count distinct ones; without the key nobody, the Renshi team included,
 * can tell which one it is. `none` (no profile) is kept: it names nothing.
 */
export function hiddenId(key: string, id: string): string {
  if (id === 'none') return id
  return createHmac('sha256', key).update(id).digest('hex').slice(0, 16)
}
