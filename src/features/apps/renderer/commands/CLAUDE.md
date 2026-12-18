# What an app's page can do: the window's side

An app's page declares what it can do now with `useCommands` (SDK 1.3, `docs/architecture/app-commands-plan.md`). The
frame keeps the `run`s and matches the keys (`frame/commands.ts`, `frame/keys.ts`); the declarations come up as the
`commands` op without them, checked by `shared/commands.ts` (the keys' grammar: one key with shift or not, or two in a
row, never mod, ctrl or alt). This folder is where the window keeps them.

- `store.ts`: one entry per place a page shows in (`AppFrame`'s `useId`, not the view's id: a view may show twice), while
  it shows: its installation (none for a preview), the app's name and logo, the page's `setTitle`, its groups. An
  embedded page (Notifications, an app's settings page in Settings) has none: it leaves the keyboard alone.
  `PlaceLive` asks the place what only it knows when the palette opens: on screen, when the keyboard was last in its frame
  (`FramePlace.focusedAt`). `pageOnScreen` = "the page": on screen, the keyboard there now or last.
- ⌘K: App reads `pageOnScreen` as the palette opens (`palette/focus.ts`, area `app`); a row runs
  `{ type: 'app-command', place, id, group }` through `dispatch` to `runCommand`, which pushes `{ type: 'command', id,
  group }` down once the palette closed, the frame given the keyboard (an id may be in several groups).
- `?` on a page with keyed commands (`shortcuts` op, only on the user's key: `UserActs.heardKey`) or the palette's
  "‹App›'s keyboard shortcuts" open `AppShortcutsSheet`, mounted once by App: one column per group with keys.
- Settings → Shortcuts (`AppKeysSettings`): each installation's keys as its pages last declared them, kept in
  `localStorage` (`renshi:app-keys:<installation>`, a group declared again replaces its own and counts as new; 12 groups
  of 40 keys at most). An app never opened is not listed. A frame that loads again drops its place's commands.
- What each place's page shows (SDK 1.6 `useScreenContext`, `setScreen`; `setPlaceShown` from an
  IntersectionObserver): `screenFor(sessionId)` is the visible place of that session's workspace that had the keyboard
  last, else the latest declared; `resolveScreen` asks its page for the item (`AppFrameHost.screenItem`). The chat's
  chip and `current_app_page` (`pages/use-shown-app-page.ts`) read it.
