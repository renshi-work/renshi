# Dictation in the message box

The renderer's side of dictation in a chat's composer (the feature: `../CLAUDE.md`; the canvas's boards 0a–5b). Main's
state comes from `useDictationState` (`use-dictation-state.ts`), one store for the composer and Settings → Voice.

## The key

`SHORTCUTS.dictate` (⌘⇧D, Ctrl+Shift+D). A menu accelerator hears no release, so `main/keys.ts` watches every
contents' `before-input-event` (the window, its frames, the browsers' pages), by its physical key (any layout), never
preventing it (Chromium would drop its release), and sends `dictate`
commands: `down` once a press, `up` with how long it was held (the letter's release, a modifier's, or the window's
blur). The Chat menu's item (its key off, `justPressed`) and the palette send `toggle`. Dispatch posts them to the chat pane while a message box is
on screen (`composerOnScreen`: the new session page's too); `SessionView` hands them to the active `Chat`. `press.ts` reads them by `shortcutMode`; a press while listening always finishes.

## The composer's side

- `controller.ts`, `DictationController`, one per `Chat` (`useDictation`), plain code over `DictationPorts`
  (tested on a fake main): `idle` → `opening` (the macOS prompt, then the microphone and `start` together; audio
  goes to main at once, which keeps it while the engine loads) → `listening` → `transcribing` (`finish`) → the words land → `idle`;
  `waiting` while a model downloads (listening starts by itself once it is in). Enter or Send while dictating
  (`submit`) holds the send: `sendRequest` tells `Chat`, which sends after the render that has the words (nothing heard: the draft as it is, if any). Esc and ×
  cancel both. A chat hidden while listening finishes.
- What the mic says (first use, downloads, errors) is one popover on it: `popovers.ts` (`modelGate`:
  decided 11, no download offered on macOS 26; `errorPopover` reads `dictationErrorCode`), drawn by `DictationPopover`.
- `recorder.ts`: `getUserMedia` (Settings' microphone, else the default), the AudioWorklet
  `pcm-worklet.ts` (`resample.ts`: downmix, 16 kHz, ~100 ms chunks, the level); a device gone is 4d:
  what was heard still lands.
- `tentative.ts` (`DictationTextExtension`, in `MessageEditor`): the tentative words are a widget decoration
  at the caret, never in the draft (not saved, sent or undone), a selection hidden under them; `landText` puts the final
  words in their place as one undoable edit, spaced as typed, tinted a second (`dictation-landed`, `tiptap.css`).
- `MicButton` (the toolbar, after the context ring) and `DictationPill` (above the box at its right, over the chat's
  end: the level on its own subscription, the time, × and ✓). Settings → Voice is page `voice` (`VOICE_SETTINGS_PAGE`).
- Telemetry: `dictation_started` (`via`, `engine`), `dictation_finished` (`outcome`, `sent`), never the words.
