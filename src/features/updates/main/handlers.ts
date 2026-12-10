import type { Handlers } from '../../../shared/ipc-contract'
import type { UpdatesCalls } from '../shared'
import type { Updater } from './updater'

/** Main's side of `window.api.updates`. */
export function updatesHandlers(updater: Updater): Handlers<UpdatesCalls> {
  return {
    get: () => updater.state(),
    check: () => updater.check(),
    install: () => updater.install()
  }
}
