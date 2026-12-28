# Star prompt

A one-time toast asking the user to star Renshi on GitHub (`REPO_URL`), once Renshi has been used a while. Renderer
only: no `main/` or `shared/`.

- When: after 10 messages sent from the composer (`THRESHOLD`, counted across launches), once the first-launch screen
  is closed, never while the update toast shows, and only after 30 s with no pointer, key or wheel input while the
  window has focus (`use-idle.ts`). Ignored, it comes back on the next launch.
- The look (DUC-1610, the night panel): `w-80`, the brand charter's night picture across the top (`renderer/night.webp`,
  a crop of the footer picture in the brand charter's illustrations) fading into the card, the white logo on its sky
  (`text-picture-foreground`), one sentence, Star on GitHub (`GitHubMark`: Lucide has no brand icons) and No thanks.
  Theme tokens of its own: `shadow-toast`, `ease-toast`, `picture-foreground`.
- Star on GitHub and No thanks end it for good: the answer is saved at once (`answerStarPrompt`), the toast leaves after
  its exit animation (`dismissStarPrompt`). After Star the button says Thank you for 900 ms once the window has the
  focus again, then it leaves. Escape does nothing (the toast is not modal).
- State: two localStorage keys of its own (`STAR_PROMPT_KEYS`). If storage cannot be read or written, it never asks.
  The logic (`renderer/star-prompt.ts`) is pure over an injected `PromptStorage`, tested in plain Node.
- Seams: `Chat.tsx` calls `recordMessageSent()` once a send resolves; `App.tsx` mounts `StarPrompt` beside the update
  toast. Telemetry: the UI event `star_prompt` (`action` star or dismiss).
