import { defineContract } from '../../../shared/ipc-contract'
import type { FrameInput, ResultFailure } from './types'

export type * from './types'
export { LIMITS } from './limits'

/** The renderer asks nothing yet: an agent's page comes with the step that shows one in a chat. */
export type InteractiveResultsCalls = Record<never, never>

/** What main tells the window of the pages it shows. Sent only while one is loaded. */
export interface InteractiveResultsEvents {
  input: { input: FrameInput }
  failed: { url: string; reason: ResultFailure }
}

export const interactiveResultsContract = defineContract<InteractiveResultsCalls, InteractiveResultsEvents>('interactiveResults', {
  calls: {},
  events: { input: true, failed: true }
})
