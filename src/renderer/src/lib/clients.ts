import type { ContractEvent } from '../../../shared/ipc-contract'

/**
 * The core contracts' clients (src/shared/contracts/), and the preload's three members that are not a contract
 * (`homeDir`, `filePath`, `appEvents`). With each feature's `renderer/client.ts`, the only modules that read
 * `window.api` (ESLint): everything else calls main through them.
 */
type Api = Window['api']

/** A contract's client, read off `window.api` on each use: importing this module touches no `window` (pure helpers
 * that call main, such as find's, load in Node tests). */
function client<K extends 'system' | 'projects' | 'settings' | 'sessions' | 'chats' | 'attachables'>(key: K): Api[K] {
  return new Proxy({} as Api[K], { get: (_target, call) => Reflect.get(window.api[key], call) })
}

export const systemClient = client('system')
export const projectsClient = client('projects')
export const settingsClient = client('settings')
export const sessionsClient = client('sessions')
export const chatsClient = client('chats')
export const attachablesClient = client('attachables')

/** The user's home folder (paths under it read `~/…`). */
export const homeDir = (): string => window.api.homeDir

/** The path of a dropped or pasted file (empty for one that has none, e.g. an image from a web page). */
export const filePath = (file: File): string => window.api.filePath(file)

/** Every event on `app:event`, of every contract, in the order main sent them (the session store reads several together). */
export const appEvents = (cb: (e: ContractEvent) => void): (() => void) => window.api.events(cb)
