import type { ModelStore } from '../engine'

export interface ModelStoreHost {
  /** Where the models live: the data folder's `speech/models/`. */
  dir: string
  /** Injected in tests. */
  fetch?: typeof fetch
}

/** The downloaded models on disk (wave 1: the local-engine agent implements it). */
export function createModelStore(_host: ModelStoreHost): ModelStore {
  throw new Error('createModelStore: not implemented yet')
}
