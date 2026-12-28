# Dictation

Speech turned into text on this computer, into a chat's message box: the mic before Send, ⌘⇧D, Settings → Voice.
The plan and every decision: `docs/architecture/dictation-plan.md`; the design: the "Dictation in the message box"
canvas (https://claude.ai/artifact/KJsbWej2R1ZDFVUGW43V2K).

## Seams

- `shared/`: the types (`types.ts`), the pinned model catalog and the language rules (`catalog.ts`: `SPEECH_MODELS`,
  `VAD_FILE`, `defaultEngine`, `engineLanguages`, `effectiveLanguage` (Apple Speech takes `fr` in a locale of it: `appleLocaleFor`), `normalizeDictation`), the IPC contract
  `dictationContract` (`window.api.dictation`, `contract.ts`). `Settings.dictation` is `DictationSettings`, changed by
  the `dictation.set` action (`main/settings.ts`).
- `main/engine.ts`: what the orchestrator knows of the engines: `LocalEngine` (transcribe-cpp in a utility process on
  a downloaded model), `AppleEngine` (Apple Speech through the Swift helper, macOS 26+), `ModelStore` (the downloads),
  each giving an `EngineSession` (feed PCM, partials, `finish` = the accurate pass, `cancel`).
- The renderer records the microphone (16 kHz mono float32) and sends it with `audio`; the text comes back as
  `partial` events (tentative, muted at the caret) and `finish`'s result (the accurate text, which replaces them).

## The orchestrator (main)

- `createDictation` (`main/dictation.ts`, its host `DictationHost`) holds the `DictationState`: Apple Speech's status, the
  models', and the engine in use, `defaultEngine(settings.engine, apple.available)`. It sends `changed` whenever the state
  differs from the last one sent (the store's or Apple's `onChange`, a settings change).
- One dictation at a time (`busy`). `start` takes the engine in use and `effectiveLanguage` of the settings' language; a
  model that is not ready rejects `model-missing` (absent, downloading, failed) or `model-damaged`. Audio sent while the
  engine starts is kept and fed once it takes audio; a cancel then stops the session as it comes. Partials go out only
  while the dictation runs. `finish` resolves with the trimmed text, `''` when nothing was heard: the composer shows
  "No speech heard" (not a rejection). An engine's rejection keeps its code, anything else is `engine-failed`, logged.
- The host gives it the store and both engines (`createModelStore`, `createLocalEngine`, `createAppleEngine`, none of
  which throws: off macOS 26 Apple Speech is there but `available: false`). A reload of the window drops the dictation
  its page ran (`windowReloaded`), and a model is deleted with the local engine unloaded (Windows keeps an open file).
- `dictationHandlers` is main's side of the contract; the microphone's leave is `src/main/shell/microphone.ts` (macOS
  asks; Windows and Linux count as granted). `src/main/index.ts` wires it: models in the data folder's `speech/models`,
  disposed at quit (downloads cancelled, their partial files kept).

## The message box and the key

The mic, its widget and popovers, the tentative words, Enter while listening, ⌘⇧D: `renderer/CLAUDE.md`.

## Settings → Voice (renderer)

- `voiceSettingsPage` (`renderer/settings.ts`, page id `voice` after Keyboard shortcuts) and its search rows. The words
  are `renderer/voice-words.ts` (tested): each model's grey line starts with its status ("On this Mac · 740 MB · …"),
  the Language row's options (Apple Speech: the system language first; a model that detects: "Detect automatically";
  a one-language model: disabled, with why).
- `VoiceModelList`: one radio per row and one 28 px slot (⋯ with Delete, download, a ring that cancels, a red arrow for
  damaged or failed, nothing for Apple Speech). Picking a model not on this computer starts its download.
- `MicrophoneControl`: "System default" and what is plugged in, with a level meter (`use-mic-level.ts`). The system is
  asked for the microphone only when the list opens or Test is pressed, never on opening the page.
- `Settings.dictation` is `userOnly` for the agent (`access.ts`): the microphone and the downloads are the user's.

## Downloaded models and the local engine

- `main/models/store.ts`: a model downloads to `<file>.part` (resumed with an HTTP Range), is checked against its
  pinned size and SHA-256, renamed, then vouched for by `<file>.verified` (a launch compares sizes, never re-hashes).
  Silero VAD comes with the first model. `download` resolves when ready or cancelled, rejects when it failed.
- `main/engines/local/`: `createLocalEngine({ store, mainDir })` forks `out/main/dictation-host.cjs` (`host-entry.ts`,
  bundled by electron.vite.config.ts) as a `utilityProcess`, from `app.asar.unpacked`; messages: `protocol.ts`. The
  model stays loaded until 5 idle minutes. Live text: Silero scores each 32 ms frame, a half-second pause closes a
  phrase, transcribed alone; the open phrase is previewed each second (`audio.ts`, `host.ts`). `finish` is one pass
  over the whole recording, cut at the best pauses into pieces of at most 30 s. A clip heard as '' is tried again with
  silence around it, then with PnC off (Canary Flash's empty answers on noisy clips); an accurate pass still empty
  while the live words were not gives those, logged. First load on Apple Silicon: ~5 s.
- Packaging: transcribe-cpp, `@transcribe-cpp/*`, koffi and `@koromix/*` are unpacked; `scripts/native-packages.cjs`
  keeps the packed arch's and fetches it when the runner has another's. No Windows arm64 build exists: the engine
  fails there with `engine-failed`. Windows needs the Visual C++ 2015–2022 redistributable ≥ 14.40 (older ones crash
  in `std::mutex` at backend init); the installer does not bring it yet.

## Apple Speech (`main/engines/apple/`)

- The helper: `native/apple-speech/main.swift`, `SpeechAnalyzer` + `SpeechTranscriber` (volatile and fast results),
  `AssetInventory` for the speech pack. `scripts/build-apple-speech.mjs` builds it (universal, macOS 26 SDK) into
  `native/apple-speech/build/` before `pnpm dev` / `pnpm build`; elsewhere, or with an older Xcode, it skips and Apple
  Speech is unavailable. Packaged: `Resources/apple-speech/` (`electron-builder.yml`), required by
  `scripts/after-pack.cjs` on macOS; release and CI select Xcode 26.
- Protocol (`protocol.ts`): `status` prints one JSON line (locales, installed, system locale); `transcribe <locale>`
  prints `locale`, `pack` progress, `ready`, `partial` (the whole tentative text), and after stdin's EOF `final`, or
  `error`. stdin is raw 16 kHz mono float32 PCM; cancel = kill. One process per dictation (~0.15 s to `ready`).
- `speech.ts` (`createAppleSpeech`, tested against `main/engines/apple/testing/fake-helper.mjs`): `start` resolves
  once the helper listens (after the pack, shown in `status().pack`); `locale.ts` turns `fr` into `fr-BE` (the
  system's) or `fr-FR`.
- No permission of its own: the renderer has the microphone; SpeechAnalyzer asks for no speech recognition prompt
  (tried as the child of a launched Electron app without `NSSpeechRecognitionUsageDescription`).
