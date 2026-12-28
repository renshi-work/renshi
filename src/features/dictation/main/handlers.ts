import type { Handlers } from '../../../shared/ipc-contract'
import { isSpeechModelId, type DictationCalls, type MicrophoneAccess, type SpeechModelId } from '../shared'
import type { Dictation } from './dictation'

/** The system's microphone access (macOS asks; elsewhere it is given): main's shell/microphone.ts. */
export interface MicrophoneHost {
  access(): MicrophoneAccess
  ask(): Promise<boolean>
  openSettings(): Promise<void>
}

const model = (value: unknown): SpeechModelId => {
  if (!isSpeechModelId(value)) throw new Error(`Unknown voice model "${String(value)}".`)
  return value
}

/** Main's side of `window.api.dictation`. */
export function dictationHandlers(dictation: Dictation, microphone: MicrophoneHost): Handlers<DictationCalls> {
  return {
    get: () => dictation.state(),
    download: (m) => dictation.download(model(m)),
    cancelDownload: (m) => dictation.cancelDownload(model(m)),
    remove: (m) => dictation.remove(model(m)),
    microphoneAccess: () => microphone.access(),
    askMicrophone: () => microphone.ask(),
    openMicrophoneSettings: () => microphone.openSettings(),
    start: (id) => dictation.start(String(id)),
    audio: (id, pcm) => dictation.audio(String(id), pcm),
    finish: (id) => dictation.finish(String(id)),
    cancel: (id) => dictation.cancel(String(id))
  }
}
