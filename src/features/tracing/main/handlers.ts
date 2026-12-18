import type { Handlers } from '../../../shared/ipc-contract'
import type { TracingCalls } from '../shared'
import type { Tracing } from './service'

/** Main's side of `window.api.tracing`. */
export function tracingHandlers(tracing: Tracing): Handlers<TracingCalls> {
  return {
    state: async () => tracing.state(),
    setSecret: async (tool, field, value) => tracing.setSecret(tool, field, value),
    sendTest: () => tracing.sendTest()
  }
}
