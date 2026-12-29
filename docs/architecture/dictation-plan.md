# Dictation in the message box

Speak into a chat's message box instead of typing. The speech is turned into text on this computer: no Claude, no
OpenAI, no key, and the audio never leaves the machine. Status: investigation done (2026-12-28), design next, nothing
built.

## How T3 Code does it (read from T3 Code 0.1.17's app bundle)

- **Engine: [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp)** (MIT), the C/C++ speech-to-text
  library of the open-source dictation app Handy, built on ggml (the llama.cpp / whisper.cpp runtime). It runs
  Whisper, Parakeet, Canary, Moonshine, Voxtral, Cohere Transcribe… on CPU, Metal, CUDA and Vulkan. Its npm package
  `transcribe-cpp` (0.6.0, MIT) calls the library through `koffi` (FFI, no compiling) and picks a prebuilt native
  package per platform: `@transcribe-cpp/darwin-arm64-metal`, `darwin-x64-cpu`, `win32-x64-cpu-vulkan`,
  `linux-x64-cpu-vulkan`, `linux-arm64-cpu-vulkan` (~10 MB of dylibs on Apple Silicon).
- **The model is downloaded on first use**, not shipped: a GGUF file from Hugging Face
  (`https://huggingface.co/handy-computer/<model>/resolve/<revision>/<file>`), pinned by revision, size and SHA-256,
  resumed from a `.part` file, then marked `.verified`. On this Mac T3 downloaded
  `parakeet-unified-en-0.6b-Q8_0.gguf` (731 MB, its default) and `silero-vad-v6.2-F32.gguf` (1.2 MB, voice activity
  detection: skips silence and noise) into `~/.t3/userdata/speech/models/`. It reuses a copy Handy or the Hugging
  Face cache already has.
- **A catalog of ~50 models** with per-language accuracy grades and speed (seconds per 30 s of audio, CPU and GPU).
  The ones that matter for us:

  | Model | Size | Languages | Live text | Licence |
  |---|---|---|---|---|
  | Parakeet Unified English 0.6B (T3's default) | 731 MB | English | yes | NVIDIA "other" |
  | Parakeet TDT 0.6B v3 | 740 MB | 25 European (en, fr, de, es, nl…) | no | CC-BY-4.0 |
  | Cohere Transcribe 2 Nano | 528 MB | 14 | no | Apache-2.0 |
  | Canary 180M Flash | 218 MB | en, de, es, fr | no | CC-BY-4.0 |
  | Whisper Medium | 832 MB | ~100 (slower) | — | Apache-2.0 |

  "No live text" still means fast: Parakeet runs ~1.2 s per 30 s of speech on a GPU, ~2.2 s on CPU, so the text
  lands about a second after you stop.
- **Second engine on macOS 26+: Apple Speech** (`SpeechAnalyzer`), through a 160 KB Swift helper
  (`Resources/apple-speech/t3-apple-speech`), used only when the Darwin kernel is ≥ 25. macOS downloads its own
  language asset; nothing for the app to ship or host.
- **Optional cloud destinations** with the user's own key (OpenAI, Grok, OpenRouter, ElevenLabs), and an optional
  "clean up the transcript" pass through a text model (sends text, never audio). Off by default.
- **Capture**: the renderer records with `getUserMedia` and an `AudioWorklet` (16 kHz mono float32 PCM, a level
  meter for the waveform), streams it to the engine, which runs out of the UI process. The composer's mic button
  shows a small live waveform; a shortcut "Composer: Start or Finish Dictation" works as tap-to-toggle or
  hold-to-talk. Errors are short and specific ("No mic found", "Mic blocked", "No speech heard", "Mic disconnected").

## Proposal for Renshi

Do what T3 does, minus the parts we do not need yet.

- **Engines: Apple Speech on macOS 26+, `transcribe-cpp` everywhere** (MIT, fits our Apache-2.0 rule, prebuilt
  for macOS, Windows and Linux; see Decided). Cloud destinations and the cleanup pass are later, if ever.
- **Where it runs**: a utility process of its own (`utilityProcess.fork`), started on the first dictation and stopped
  after some idle minutes, so a 700 MB model never sits in main or the renderer. Main owns the model files and the
  download; the renderer captures the mic and sends PCM over a `MessagePort` to the utility process; the text comes
  back the same way and is inserted at the caret of the chat's TipTap document.
- **Models**: a short curated list (3–4 of the table above), pinned by revision and SHA-256, downloaded once into
  the data folder (`speech/models/`), with Silero VAD. Default: **Parakeet TDT 0.6B v3** (multilingual, French
  included, CC-BY-4.0 → a line in `NOTICE`), unless live text while speaking matters more than languages (then
  Parakeet Unified English, English only).
- **Packaging**: `asarUnpack` `node_modules/@transcribe-cpp/**` and `koffi`; the native packages for each target in
  `electron-builder.yml`. macOS already has `com.apple.security.device.audio-input` and `NSMicrophoneUsageDescription`
  (its text only names the browser's pages: add dictation). Windows needs the VC++ 2015–2022 redistributable ≥ 14.40.
- **Permissions**: the window's own frame keeps Electron's answer for `media` (`frame-kinds.ts`); on macOS ask with
  `systemPreferences.askForMediaAccess('microphone')` at the first dictation.
- **Settings**: a Voice section (model, its size and delete, microphone, shortcut mode).
- **Scope v1**: the chat's message box only. Later: the queue's Edit box, the AskCard's "Something else", comment
  drafts.

## For the design (Fable)

The flows to draw, with every state: first use (consent + download with progress, then listening starts by itself),
listening (waveform, how to stop, how to cancel), transcribing, the text landing in a draft that already has text,
the shortcut (tap vs hold), errors (no mic, mic blocked, no speech, download failed, model missing), the Voice
settings. Constraints: the toolbar's two groups never trade places and nothing there moves at the first message
(`src/renderer/src/chat/CLAUDE.md`); the row stays one line at any width.

## Decided (2026-12-28, on the first canvas)

1. **Enter or Send while listening** does what T3 does (its `queueSubmission`): it stops the recording, holds the send
   until the words land in the draft, then sends them. Esc cancels.
2. **Default downloadable model: multilingual**, Parakeet TDT 0.6B v3 (the words land after you stop).
3. **Shortcut mode as in T3**: one key, `Auto` by default (a short press toggles, a long press is hold-to-talk), with
   a setting Auto / Tap to toggle / Hold to talk.
4. **Key: ⌘⇧D** (Ctrl+Shift+D on Windows and Linux), as in T3. It is today's Open downloads (`showDownloads`), which
   moves: ⌘⇧J on macOS (Chrome's key); Windows and Linux per the canvas.
5. **The mic sits in the right group, before Send.**
6. **Apple Speech now**: on macOS 26+ it is the default (no download; macOS may fetch its speech pack once), and the
   user can still pick a downloaded model in Settings → Voice. Elsewhere, and on older macOS, the Parakeet download.
   So two engines: Apple Speech through a small Swift helper (like T3's `t3-apple-speech`) and `transcribe-cpp`.

On the third canvas:

7. **Settings → Voice is a list** (direction iii): every row ends with one fixed slot (⋯, download, a progress ring
   that cancels, or nothing for Apple Speech); status and size are one grey line; Delete only in ⋯.
8. **Open downloads gets a key everywhere**: ⌘⇧J on macOS, Alt+Shift+D on Windows and Linux.
9. **The Language row always shows** and lists only the selected model's languages; a model that finds the language
   itself leads with "Detect automatically"; a single-language model disables the row and says why.
10. **Words while you speak, for every engine, the final text for accuracy**: tentative words show muted at the caret
    (Apple Speech's partial results; a downloaded model's phrases at each pause), and on finish the accurate pass over
    the whole recording replaces them. Esc removes them.
11. **On macOS 26 the mic never offers a download**: models download only from Settings → Voice; the mic says when the
    picked one is still downloading. Without Apple Speech the first click still offers the download.
