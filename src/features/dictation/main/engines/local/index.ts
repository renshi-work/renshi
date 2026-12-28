import type { LocalEngine, ModelStore } from '../../engine'

export interface LocalEngineHost {
  store: ModelStore
  /** The folder of main's bundle (`out/main`, inside app.asar once packaged): the utility process's script is built there. */
  mainDir: string
}

/** transcribe-cpp in a utility process (wave 1: the local-engine agent implements it). */
export function createLocalEngine(_host: LocalEngineHost): LocalEngine {
  throw new Error('createLocalEngine: not implemented yet')
}
