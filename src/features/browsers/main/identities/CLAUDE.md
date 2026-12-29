# Browser identities and bookmarks

The rules of the `identity.*` and `bookmark.*` settings actions (`settings.ts`, `bookmarks.ts`), dispatched by
`applySettingsAction` in `src/main/settings/actions.ts` like every other setting. The UI is in `../../renderer/`.

## Identities

- An identity is app-wide (`Settings.browserIdentities`): a name, its sign-ins (the partition
  `persist:renshi-identity-<id>`) and what its pages get: language (BCP 47), time zone (IANA) and light / dark; unset =
  this computer's, and one description the agent reads in every project that has it. A project has an identity or
  not (`ProjectSettings.browserIdentities`, in the order they were given): given, the agent opens it without asking.
- Creating by name reuses the identity of that name (case aside): an identity is never created twice. A project given
  one gets it last; a description given on creation becomes the identity's own (trimmed, '' removes it).
- Files saved with Allow / Ask / Never and a description per project are migrated on load
  (`shared/identity-migration.ts`): Never is taken out of the project, the others are given, and where projects
  described an identity differently the project that browsed on it last (its history) keeps its text. `getSettings`
  saves the result at once, so the history is read a single time.
- Opening a browser on one moves its "last used" (`identity.used`). An agent whose briefing lists them (the
  Browser section) is told of a rename, a description or a bookmark change with its next message, as of an identity
  given to its project or taken out of it.
- Deleting one closes its browsers in every session, clears its partition and drops its history (`WindowBrowsers`,
  `../CLAUDE.md`). Links that opened on it open in a Private browser from then on, never on another identity:
  `Settings.linksOpenIn` keeps its name (`deleted`) for the settings row until the user picks again. Clear sign-ins keeps the history; Clear history keeps the sign-ins.
- Page settings (checked by `shared/identity-settings.ts`) reach every tab of a browser on the identity over CDP
  (accept-language, locale, time zone, `prefers-color-scheme`), at tab creation and on each change; pages see them
  from their next load. Private browsers keep the computer's.

## Bookmarks

- They belong to an identity, in every project (`BrowserIdentity.bookmarks`), and every Private browser shares one set
  (`Settings.privateBookmarks`): never per project. `bookmarksOf` reads either by `BookmarkOwner`.
- A saved address is trimmed, given a scheme and never holds a user name or password (`checkBookmarkUrl`). The
  description is for the agent.
- Import from Chrome merges a profile's into an identity's (`mergeBookmarks`, `bookmark.import`, main only): added
  last, deduplicated by address, never one removed.
- The agent sees at most `AGENT_BOOKMARKS` (50) of each kind of browser's, the first in the bar's order, then "and N
  more" (`agentBookmarks`: the briefing's Browser section and its facts, `get_project_settings`): an import can bring
  1,000+.

## Extensions

`extensions.ts`: the `extension.*` actions. `extension.set` (the user's switches) refuses turning on one whose update
waits; `extension.save` and `extension.remove` are main's installer's alone (`../extensions/CLAUDE.md`), and a record
whose update waits is always off.

## What the agent may change

Field by field in `src/main/tools/settings-server/access.ts`, each change asked: through `set_browser_identity` it
gives an identity to the project (creating one by name) and sets its description (app-wide); through
`set_browser_identity_pages` the page settings; through `rename_browser_identity` the name; through `set_bookmark` /
`remove_bookmark` the bookmarks of Private browsers or of an identity the project has.
