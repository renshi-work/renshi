# Browser identities and bookmarks

The rules of the `identity.*` and `bookmark.*` settings actions (`settings.ts`, `bookmarks.ts`), dispatched by
`applySettingsAction` in `src/main/settings/actions.ts` like every other setting. The UI is in `../../renderer/`.

## Identities

- An identity is app-wide (`Settings.browserIdentities`): a name, its sign-ins (the partition
  `persist:renshi-identity-<id>`) and what its pages get: language (BCP 47), time zone (IANA) and light / dark; unset =
  this computer's. Each project picks the ones it uses (`ProjectSettings.browserIdentities`) with a description the
  agent reads and the agent's access: Allow / Ask (the default) / Never.
- Creating by name reuses the identity of that name (case aside): an identity is never created twice. A project that
  starts using one gets it last, on Ask.
- Opening a browser on one moves its "last used" (`identity.used`). A rename, and any bookmark change, marks every open
  briefing stale (names and bookmarks are in every briefing's Browser section); a project's change does as any project
  setting.
- Deleting one closes its browsers in every session, clears its partition and drops its history (`WindowBrowsers`,
  `../CLAUDE.md`). Clear sign-ins keeps the history; Clear history keeps the sign-ins.
- Page settings (checked by `shared/identity-settings.ts`) reach every tab of a browser on the identity over CDP
  (accept-language, locale, time zone, `prefers-color-scheme`), at tab creation and on each change; pages see them
  from their next load. Private browsers keep the computer's.

## Bookmarks

- They belong to an identity, in every project (`BrowserIdentity.bookmarks`), and every Private browser shares one set
  (`Settings.privateBookmarks`): never per project. `bookmarksOf` reads either by `BookmarkOwner`.
- A saved address is trimmed, given a scheme and never holds a user name or password (`checkBookmarkUrl`). The
  description is for the agent.

## What the agent may change

Field by field in `src/main/tools/settings-server/access.ts`: through `set_browser_identity` it puts an identity in the
project (creating one by name, asked as an app-wide change) and sets its description; through
`set_browser_identity_pages` the page settings (app-wide, asked); through `set_bookmark` / `remove_bookmark` the
bookmarks of Private browsers or of an identity it may use (app-wide, always asked). The name and the agent's access
are the user's: an agent never widens its own access.
