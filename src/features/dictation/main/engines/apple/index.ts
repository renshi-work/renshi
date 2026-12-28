import { existsSync } from 'node:fs'
import { release } from 'node:os'
import { join } from 'node:path'
import { isMac } from '../../../../../main/platform'
import type { AppleEngine } from '../../engine'
import { createAppleSpeech } from './speech'

export interface AppleEngineHost {
  /** `process.resourcesPath` (the packaged helper is in `apple-speech/`). */
  resourcesPath: string
  /** `app.getAppPath()` (the dev build of the helper is under it). */
  appPath: string
  packaged: boolean
}

export const HELPER_NAME = 'renshi-apple-speech'

/** Where the helper is: Resources/apple-speech/ when packaged (electron-builder.yml), else scripts/build-apple-speech.mjs's output. */
export function appleHelperPath(host: AppleEngineHost): string {
  return host.packaged ? join(host.resourcesPath, 'apple-speech', HELPER_NAME) : join(host.appPath, 'native', 'apple-speech', 'build', HELPER_NAME)
}

/** macOS 26 (Darwin 25) or later: SpeechAnalyzer's first release. */
export const speechAnalyzerOs = () => isMac && Number.parseInt(release(), 10) >= 25

/** Apple Speech through the Swift helper, macOS 26+; unavailable elsewhere, or when the helper was not built. */
export function createAppleEngine(host: AppleEngineHost): AppleEngine {
  const helper = appleHelperPath(host)
  return createAppleSpeech(speechAnalyzerOs() && existsSync(helper) ? { command: helper, args: [] } : undefined)
}
