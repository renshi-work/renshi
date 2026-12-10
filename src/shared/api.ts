/**
 * `window.api`: the contracts' clients, built by the preload from CONTRACTS, and the three members that cannot be a
 * contract call (see `Api`). A composition file: features never import it.
 */
import type { ContractsApi } from './contracts'
import type { ContractEvent } from './ipc-contract'

/**
 * `window.api`: the contracts' clients (`ContractsApi`) and what only the preload can give: a value known at load and
 * read synchronously (`homeDir`), a call on a `File` object, which cannot cross IPC (`filePath`), and the raw event
 * stream every client's `on` is built from (`events`).
 */
export interface Api extends ContractsApi {
  /** The user's home folder (tool rows write paths under it as `~/…`), passed to the preload on its command line. */
  homeDir: string
  /** The path of a file dropped or pasted in the window (empty for one that has none, e.g. an image from a web page). */
  filePath(file: File): string
  /** Every event on `app:event`, in the order main sent them (the session store reads several contracts' events together). */
  events(cb: (e: ContractEvent) => void): () => void
}
