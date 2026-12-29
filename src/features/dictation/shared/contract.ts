import { defineContract } from '../../../shared/ipc-contract'
import type { DictationState, SpeechModelId } from './types'

/** Microphone access as the system reports it (macOS); elsewhere always `granted`. */
export type MicrophoneAccess = 'granted' | 'denied' | 'restricted' | 'not-determined'

/** What the composer and Settings → Voice ask of main: `window.api.dictation`. */
export interface DictationCalls {
  /** Apple Speech, the models on this computer and the engine in use. */
  get(): Promise<DictationState>
  /** Starts (or resumes) a model's download; `changed` reports its progress. */
  download(model: SpeechModelId): Promise<void>
  /** Stops a download; the partial file is kept for a resume. */
  cancelDownload(model: SpeechModelId): Promise<void>
  /** Deletes a downloaded model from this computer. */
  remove(model: SpeechModelId): Promise<void>
  /** The system's microphone access, without asking. */
  microphoneAccess(): Promise<MicrophoneAccess>
  /** Asks for microphone access (macOS shows its prompt the first time); true when granted. */
  askMicrophone(): Promise<boolean>
  /** Opens the system's microphone privacy settings. */
  openMicrophoneSettings(): Promise<void>
  /**
   * Starts dictation `id` on the engine in use (the settings' language): loads the model, or fetches Apple's speech
   * pack (`changed` shows its progress). Resolves when the engine takes audio; rejects with `dictation:<code>`.
   */
  start(id: string): Promise<void>
  /** 16 kHz mono float32 PCM for dictation `id`, in order, as recorded. */
  audio(id: string, pcm: Float32Array): void
  /** Ends dictation `id`: the accurate pass over the whole recording. Resolves with the final text ('' when nothing was heard). */
  finish(id: string): Promise<{ text: string }>
  /** Drops dictation `id`: nothing is transcribed. */
  cancel(id: string): void
}

export interface DictationEvents {
  /** The state changed: a download's progress, a model ready or deleted, the speech pack, the engine picked. */
  changed: { state: DictationState }
  /** The tentative text of dictation `id` so far, whole (not a delta): shown muted at the caret until `finish`. */
  partial: { id: string; text: string }
}

export const dictationContract = defineContract<DictationCalls, DictationEvents>('dictation', {
  calls: {
    get: 'invoke',
    download: 'invoke',
    cancelDownload: 'invoke',
    remove: 'invoke',
    microphoneAccess: 'invoke',
    askMicrophone: 'invoke',
    openMicrophoneSettings: 'invoke',
    start: 'invoke',
    audio: 'send',
    finish: 'invoke',
    cancel: 'send'
  },
  events: { changed: true, partial: true }
})
