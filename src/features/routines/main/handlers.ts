import type { Handlers } from '../../../shared/ipc-contract'
import type { RoutinesCalls } from '../shared'
import type { RoutineCenter } from './host'

/** Main's side of `window.api.routines`. */
export function routinesHandlers(center: RoutineCenter): Handlers<RoutinesCalls> {
  return {
    state: () => center.state(),
    change: (id, patch) => center.change(id, patch),
    duplicate: (id) => center.duplicate(id),
    delete: (id) => center.delete(id),
    setPaused: (id, paused) => void (paused ? center.pause(id) : center.resume(id)),
    run: (id) => center.run(id, 'user'),
    disallow: (id, allowance) => center.disallow(id, allowance)
  }
}
