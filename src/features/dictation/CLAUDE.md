# Dictation

Speech turned into text on this computer, into a chat's message box: the mic before Send, ⌘⇧D, Settings → Voice.
The plan and every decision: `docs/architecture/dictation-plan.md`; the design: the "Dictation in the message box"
canvas (https://claude.ai/artifact/KJsbWej2R1ZDFVUGW43V2K).

## Seams

- `shared/`: the types (`types.ts`), the pinned model catalog and the language rules (`catalog.ts`: `SPEECH_MODELS`,
  `VAD_FILE`, `defaultEngine`, `engineLanguages`, `effectiveLanguage`, `normalizeDictation`), the IPC contract
  `dictationContract` (`window.api.dictation`, `contract.ts`). `Settings.dictation` is `DictationSettings`, changed by
  the `dictation.set` action (`main/settings.ts`).
- `main/engine.ts`: what the orchestrator knows of the engines: `LocalEngine` (transcribe-cpp in a utility process on
  a downloaded model), `AppleEngine` (Apple Speech through the Swift helper, macOS 26+), `ModelStore` (the downloads),
  each giving an `EngineSession` (feed PCM, partials, `finish` = the accurate pass, `cancel`).
- The renderer records the microphone (16 kHz mono float32) and sends it with `audio`; the text comes back as
  `partial` events (tentative, muted at the caret) and `finish`'s result (the accurate text, which replaces them).

## Downloaded models and the local engine

- `main/models/store.ts`: a model downloads to `<file>.part` (resumed with an HTTP Range), is checked against its
  pinned size and SHA-256, renamed, then vouched for by `<file>.verified` (a launch compares sizes, never re-hashes).
  Silero VAD comes with the first model. `download` resolves when ready or cancelled, rejects when it failed.
- `main/engines/local/`: `createLocalEngine({ store, mainDir })` forks `out/main/dictation-host.cjs` (`host-entry.ts`,
  bundled by electron.vite.config.ts) as a `utilityProcess`, from `app.asar.unpacked`; messages: `protocol.ts`. The
  model stays loaded until 5 idle minutes. Live text: Silero scores each 32 ms frame, a half-second pause closes a
  phrase, transcribed alone; the open phrase is previewed each second (`audio.ts`, `host.ts`). `finish` is one pass
  over the whole recording, cut at the best pauses into pieces of at most 30 s. First load on Apple Silicon: ~5 s.
- Packaging: transcribe-cpp, `@transcribe-cpp/*`, koffi and `@koromix/*` are unpacked; `scripts/native-packages.cjs`
  keeps the packed arch's and fetches it when the runner has another's. No Windows arm64 build exists: the engine
  fails there with `engine-failed`. Windows needs the Visual C++ 2015–2022 redistributable ≥ 14.40 (older ones crash
  in `std::mutex` at backend init); the installer does not bring it yet.
