/**
 * What main and the dictation host (the utility process running transcribe-cpp) say to each other, as structured-clone
 * messages (`utilityProcess` `postMessage` / `process.parentPort`). PCM travels as a `Float32Array`. Requests carry an
 * `id` answered by one `reply`; `partial` comes by itself while a dictation runs. One dictation at a time.
 */

/** The host's file, next to main's `index.js` (built by electron.vite.config.ts, unpacked: electron-builder.yml). */
export const DICTATION_HOST = 'dictation-host.cjs'

/** Main → host. */
export type ToHost =
  /** Loads the model (kept until another one is asked for) and Silero, then starts dictation `session`. */
  | { type: 'begin'; id: number; session: number; modelPath: string; vadPath?: string; language?: string }
  | { type: 'audio'; session: number; pcm: Float32Array }
  /** The accurate pass over the whole recording; replied with the text ('' when no speech was heard). */
  | { type: 'finish'; id: number; session: number }
  | { type: 'cancel'; session: number }
  /** Frees the model and Silero; the process may then exit. */
  | { type: 'unload'; id: number }

/** Why a request failed, mapped to a `DictationErrorCode` by main. */
export type HostErrorKind = 'load' | 'engine'

/** Host → main. */
export type FromHost =
  | { type: 'ready' }
  | { type: 'reply'; id: number; ok: true; text?: string }
  | { type: 'reply'; id: number; ok: false; kind: HostErrorKind; message: string }
  | { type: 'partial'; session: number; text: string }
  /** For main's log: what the host did (load times, the backend), never the words. */
  | { type: 'log'; message: string }
