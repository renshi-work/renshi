# Apps, renderer side

Core imports only `index.ts`. The feature's words and rules are in ../CLAUDE.md; the folders with rules of their own
have a CLAUDE.md (`runtime/`, `host/`, `views/`, `pages/`, `commands/`, `marketplace/`, `install/`, `connector/`, `items/`; `sharing/`'s are
`main/sharing/CLAUDE.md`).

- What core gives at startup: `setViewSessions` (App: sessions with their status already worked out, so nothing here
  reads `SessionMeta`), `setViewProjects`, `setViewActions`, `setChatOnScreen`.
- What the feature registers in core: `items/kind.tsx` (the `app-item` kind in core's `KINDS`), `settings.tsx`
  (Settings → Apps: the Marketplace and one page per installation), `views/tab.tsx` (one workspace tab per view placed
  in sessions, `app:<view id>`), `pages/tab.tsx` (one per app page open, `app:page:<id>`), `notifications.tsx` (the notifications' `NotificationsAppsHost`).
- `app-settings/`: the settings Renshi draws for an app: their cards (the Settings tab of its page and of a preview) and the
  gear of a view's row (`AppSettingsGear`: the same cards in a popover, or the app's `/settings`).
- An app's page runs in its own frame (`host/CLAUDE.md`, `frame/CLAUDE.md`): nothing of its code or CSS enters Renshi's
  window.
- `AppLogo`: the manifest's `icon` (a square SVG or PNG of at least 256 px in the folder, drawn like a phone app's
  icon, sent as a data URL), else the app's initial on a `bg-muted` tile. `useAppIcons` lists apps once, again when an
  installation's app changes.
- An app gets the whole pane everywhere (no column, no padding). A folder artifact with a manifest (`isAppFolder`)
  opens on itself and agent-artifacts runs it.
- Toasts: Renshi's own Toaster is `RENSHI_TOASTER`; each app's host mounts its own sonner `Toaster`.
- The screens of an installation (`AppScreen`, `AppViewScreen`, its Settings page) leave only when something they
  showed disappears: a fresh install's settings may arrive after the screen.
- What a page shows (SDK 1.6, B): `screen/` (`ScreenContextChip`, mounted once by core's `Chat.tsx` above the message
  box, and `screen/suggestion.ts`, its words and when it shows: once per thing, not again after × or once taken, never when
  attached already) and `ask/` (`AskAgentBox`, drawn by `host/AppFrame.tsx` over the page's place on the page's
  `askAgent` or ⌘J; where it sends first and its keys: `ask/ask-box.ts`).
