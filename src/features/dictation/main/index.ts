/** The dictation feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { dictationSet } from './settings'
export type { AppleEngine, EngineSession, EngineStartOptions, LocalEngine, ModelStore } from './engine'
export { createModelStore, type ModelStoreHost } from './models/store'
export { createLocalEngine, type LocalEngineHost } from './engines/local'
export { createAppleEngine, type AppleEngineHost } from './engines/apple'
export { createDictationKeys, type KeyInput } from './keys'
export { createDictation, type Dictation, type DictationHost } from './dictation'
export { dictationHandlers, type MicrophoneHost } from './handlers'
