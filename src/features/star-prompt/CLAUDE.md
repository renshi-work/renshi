# Star prompt

A one-time toast asking the user to star Renshi on GitHub (`REPO_URL`), once Renshi has been used a while. Renderer
only: no `main/` or `shared/`.

- When: after 10 messages sent from the composer (`THRESHOLD`, counted across launches), once the first-launch screen
  is closed, never while the update toast shows, and only after 30 s with no pointer, key or wheel input while the
  window has focus (`use-idle.ts`). Ignored, it comes back on the next launch.
- A toast's width (`w-sm`), not held to the sidebar's like the update toast.
- Star on GitHub, Dismiss and × end it for good. Escape does nothing (the toast is not modal).
- State: two localStorage keys of its own (`STAR_PROMPT_KEYS`). If storage cannot be read or written, it never asks.
  The logic (`renderer/star-prompt.ts`) is pure over an injected `PromptStorage`, tested in plain Node.
- Seams: `Chat.tsx` calls `recordMessageSent()` once a send resolves; `App.tsx` mounts `StarPrompt` beside the update
  toast. Telemetry: the UI event `star_prompt` (`action` star or dismiss).
