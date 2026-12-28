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
