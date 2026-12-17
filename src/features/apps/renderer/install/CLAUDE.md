# Install, keys and the preview

The keys' model is `main/keys/CLAUDE.md`.

- "Install" on a folder artifact (`InstallAppButton` in its header): copies the files (main's `installAppFiles`), then
  `InstallAppDialog`, then the installation full screen at its home (screen `app`, no homepage). It reads "Update app"
  when the agent changed it, else "Installed".
- `InstallAppDialog` always opens, the first time too (mounted with a `key` per opening): "Install ‹app›", or "Add
  another ‹app›" with the name "‹app› 2" selected. Name, then one password field per key with Get a key (the key's
  `link`). Install is enabled once every key is typed (optional ones aside); it checks them, shows a refusal under its
  field, else creates the installation with the checks.
- `useAppKeys` (also Change key and the composer's card) asks the app's `describeKeys` from the start (the address alone until one is typed, at once) and as the site is typed (an app
  without a site key: its first plain key): fields shown, filled, labels, Get one links, a select, hints, numbered steps,
  a line, a problem (`main/keys/CLAUDE.md`). A refused key shows even when hidden. A key the preview already holds shows as its line with "Use another".
- Install shows no source, publisher or license (they are on the app's page), only "Not reviewed by Renshi" when it
  applies (`NotReviewed`); Make my own copy keeps them (`AppFactsBlock`).
- With a connector the dialog says "Connecting…", then a toast with Review (`announceInstalled`); an "Update app" that
  brings a connector shows its twin.
- The preview (`AppPreview`): tabs Preview · Notifications · Alerts · Settings · Connector, the row only when there is
  more than Preview (`setup: true` opens on Settings the first time). Notifications and Alerts when its server.ts
  reports notifications (`PreviewNotifications.tsx`): the
  real list with the key entered while building (`NotificationsPane`), Add key without one, Refresh in the row, Show
  as banner; Alerts = the preview's own switches (`app.preview.alerts`), never carried by Install or Update app. The
  pane tells main it is up (`watchPreviewNotifications`).
- check_app's `renshi://preview/<artifact>/notifications` link is a chip in the answer (`PreviewLinkChip`) that opens the
  tab. Connector without a key: "Add a … to connect"; when the agent keeps its own: "Claude Code keeps its own …
  connector". Once installed the row has Add as view.
- The artifact header's line under the title (`AppKeyLine`): "Needs a Sentry token" + Add key / connected / refused +
  Change key / "Key saved". Change key… is first in ⋯ (`ChangeAppKeyDialog`, "Add key" when none).
- `AppDataLine`: whether an edit's changes work with the installed data its preview was copied from.
- Not done: link chips to a preview's key, "Reset preview data…", pruning `appPreviews` of deleted sessions.
