import { defineContract } from '../../../shared/ipc-contract'
import type { Routine, RoutineAllowance, RoutinePatch, RoutineRun, RoutinesState } from './routines'

export type * from './routines'
export { isRoutineAsk, LONGEST_NAME, NO_ROUTINES, routineLink, routineOfLink, runActive } from './routines'
export * from './schedule'

/** What the Routines screen asks of main: `window.api.routines`. Creating one is the agent's `create_routine` only. */
export interface RoutinesCalls {
  state(): Promise<RoutinesState>
  change(id: string, patch: RoutinePatch): Promise<Routine>
  /** The same again, named "X 2", paused. */
  duplicate(id: string): Promise<Routine>
  /** It never runs again; the sessions it started stay. */
  delete(id: string): Promise<void>
  setPaused(id: string, paused: boolean): Promise<void>
  /** "Run now": a run on top of the planned ones. Resolves once its session exists, rejects when it could not start. */
  run(id: string): Promise<RoutineRun>
  /** Asks again for something "Allow for this routine" allowed. */
  disallow(id: string, allowance: RoutineAllowance): Promise<void>
}

export interface RoutinesEvents {
  /** A routine, its next time or a run changed. */
  changed: { state: RoutinesState }
}

export const routinesContract = defineContract<RoutinesCalls, RoutinesEvents>('routines', {
  calls: { state: 'invoke', change: 'invoke', duplicate: 'invoke', delete: 'invoke', setPaused: 'invoke', run: 'invoke', disallow: 'invoke' },
  events: { changed: true }
})
