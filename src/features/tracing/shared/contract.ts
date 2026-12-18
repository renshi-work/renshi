import { defineContract } from '../../../shared/ipc-contract'
import type { TracingResult, TracingState, TracingToolId } from './types'

/** What Settings → Tracing, a project's Tracing tab and the "Traced" mark ask of main: `window.api.tracing`. */
export interface TracingCalls {
  /** Whether the tool picked is set up, the keys saved (ids only) and the last send's result. */
  state(): Promise<TracingState>
  /** A key or an Other header's value into the keychain (null forgets it). Rejects with the keychain's reason. */
  setSecret(tool: TracingToolId, field: string, value: string | null): Promise<void>
  /** Sends "Renshi test trace" to the tool picked, the switch on or off. Resolves with the result (also the new status). */
  sendTest(): Promise<TracingResult>
}

export interface TracingEvents {
  /** The state changed: a key saved, a send's result, the tool or address changed, a test started or ended. */
  changed: { state: TracingState }
}

export const tracingContract = defineContract<TracingCalls, TracingEvents>('tracing', {
  calls: { state: 'invoke', setSecret: 'invoke', sendTest: 'invoke' },
  events: { changed: true }
})
