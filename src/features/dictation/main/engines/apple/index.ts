import type { AppleEngine } from '../../engine'

export interface AppleEngineHost {
  /** `process.resourcesPath` (the packaged helper is in `apple-speech/`). */
  resourcesPath: string
  /** `app.getAppPath()` (the dev build of the helper is under it). */
  appPath: string
  packaged: boolean
}

/** Apple Speech through the Swift helper, macOS 26+; unavailable elsewhere (wave 1: the Apple Speech agent implements it). */
export function createAppleEngine(_host: AppleEngineHost): AppleEngine {
  throw new Error('createAppleEngine: not implemented yet')
}
