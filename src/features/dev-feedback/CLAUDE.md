# Dev feedback

The UI feedback widget of `pnpm dev`: notes on elements or screens, collected in batches for Claude Code or pushed to
Linear. Never in a production build.

## Behaviour

Bottom-left "Feedback" button. ⌥F (or "Point at an element") starts picking: crosshair + outline, the click selects
without triggering the app; Esc/⌥F stops. Write the note, ⌘↵ saves. "Note on this screen" for the whole screen. Notes
collect in a batch; "Copy prompt" copies it, "Save to file" writes `.dev-feedback/batch-<n>.md` and copies its path
(tell Claude Code "read .dev-feedback/batch-3.md"). Either one marks the batch sent; new notes go to the next batch.
Check notes off once verified; pins sit next to their elements on the screen they were made on (eye toggles them).

Each note records the screen (session/new/settings page, session id, workspace tab, sidebar, window, theme), the React
component chain with source files (from the dev-only `_debugOwner`/`_debugStack` fiber fields), nearest `data-slot`,
classes, selector, and a PNG of the element in `.dev-feedback/` (gitignored). Notes live in localStorage
(`renshi:dev-feedback`). ⌥F is a renderer keydown listener on purpose (dev tool, not a product shortcut).

"Push to Linear" turns a batch into one ticket: title (its first note unless changed), assignee, priority and existing
labels are chosen in the panel, then the batch is sent and keeps its ticket ("Open DUC-…"). In the ticket each note has
its details for the agent folded under it. An agent gets the ticket as its delegate, with the pusher as assignee, and
starts right away. The form starts on the newest agent and the `Desktop app` label. A failed push keeps the notes and the
choices.

The first push asks for a personal Linear API key, so the ticket is in the name of who pushes it: agents only take work
from some people. The key stays in main, encrypted (`dev-feedback-secrets.json`).

## Seams

- `shared/`: `DEV_FEEDBACK_CHANNELS` and `DevFeedbackApi`. Its own channels, not a contract: a contract is listed in
  `CONTRACTS`, so the preload would build it and main would implement it in production too. The preload exposes
  `window.devFeedback` only behind `import.meta.env.DEV`; `contracts.test.ts` counts the channels as hand-written.
- `main/registerDevFeedbackIpc`: screenshots of the app window and the batch files. Core's `index.ts` imports
  `features/dev-feedback/main` dynamically, behind `import.meta.env.DEV && !app.isPackaged`.
- `main/linear.ts`: Linear's GraphQL API, plain Node on `LinearDeps`. This repository is public: no names of people or
  agents here, they come from Linear. The ticket's id is made by us, so a retry after a lost answer finds the ticket
  instead of making a second one. Main only uploads PNGs of `.dev-feedback/`.
- `renderer/`: a self-contained dev folder (several components per file is fine). Its entry gives `reportScreen`
  (`App` and `WorkspacePanel` report their part of the screen) and `loadFeedbackWidget` (`main.tsx`'s `lazy`, its own
  chunk). The form's menus open in the panel, not in a portal: the widget keeps its own events, and a portal is outside it.

Every call site stays behind `import.meta.env.DEV`: then the build drops the calls, the imports and the chunk. After a
change, `pnpm build` then grep `out/` for "dev-feedback", "devFeedback", "Note on this screen" or "Connect Linear": nothing
may match.
