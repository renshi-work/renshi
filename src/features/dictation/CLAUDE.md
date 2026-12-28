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

## The key

`SHORTCUTS.dictate` (⌘⇧D, Ctrl+Shift+D). A menu accelerator hears no release, so `main/keys.ts` watches every
contents' `before-input-event` (the window, its frames, the browsers' pages), prevents the key and sends `dictate`
commands: `down` once a press, `up` with how long it was held (the letter's release, a modifier's, or the window's
blur). The Chat menu's item and the palette send `toggle`. Dispatch posts them to the chat pane only on the session's
screen; `SessionView` hands them to the active `Chat`. `renderer/press.ts` reads them by `shortcutMode`.

## The renderer: the message box

- `renderer/controller.ts`, `DictationController`, one per `Chat` (`useDictation`), plain code over `DictationPorts`
  (tested on a fake main): `idle` → `opening` (main's state, the macOS prompt, the microphone and `start` together;
  audio said while the engine loads waits for it) → `listening` → `transcribing` (`finish`) → the words land → `idle`;
  `waiting` while a model downloads (listening starts by itself once it is in). Enter or Send while dictating
  (`submit`) holds the send: `sendRequest` tells `Chat`, which sends after the render that has the words. Esc and ×
  cancel both. A chat hidden while listening finishes.
- What the mic says (first use, downloads, errors) is one popover on it: `renderer/popovers.ts` (`modelGate`:
  decided 11, no download offered on macOS 26; `errorPopover` reads `dictationErrorCode`), drawn by `DictationPopover`.
- `renderer/recorder.ts`: `getUserMedia` (Settings' microphone, else the default), the AudioWorklet
  `renderer/pcm-worklet.ts` (`renderer/resample.ts`: downmix, 16 kHz, ~100 ms chunks, the level); a device gone is 4d:
  what was heard still lands.
- `renderer/tentative.ts` (`DictationTextExtension`, in `MessageEditor`): the tentative words are a widget decoration
  at the caret, never in the draft (not saved, sent or undone), a selection hidden under them; `landText` puts the final
  words in their place as one undoable edit, spaced as typed, tinted a second (`dictation-landed`, `tiptap.css`).
- `MicButton` (the toolbar, after the context ring) and `DictationPill` (above the box at its right, over the chat's
  end: the level on its own subscription, the time, × and ✓). Settings → Voice is page `voice` (`VOICE_SETTINGS_PAGE`).
- Telemetry: `dictation_started` (`via`, `engine`), `dictation_finished` (`outcome`, `sent`), never the words.
