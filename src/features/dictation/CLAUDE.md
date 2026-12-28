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
