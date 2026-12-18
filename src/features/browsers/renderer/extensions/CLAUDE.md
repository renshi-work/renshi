# Extensions in the renderer

Identities' Chrome extensions as the browser panel and Settings show them. Main's side (install, runtime, walls, asks):
`../../main/extensions/CLAUDE.md`; the feature's rules: `../../CLAUDE.md`.

## In the panel

- `toolbar-extensions.ts` (pure, tested): pinned icons, then the puzzle (`ExtensionsMenu`), on an identity browser
  with any; none on a Private one (⋯ says why). Below 640 px the icons fold into the puzzle, below 480 px the puzzle
  into ⋯ ("Extensions"). While a chat drives the browser, what agents can't use is grey with a mark (its popover:
  Take back). A popup opens once no overlay is open, under its icon; any overlay closes it.
- `ExtensionRows` (per browser): adding, added, failed (Try again: the same token), the Private store's row. The hook
  asks the store's consent (also one main held while the session was off screen: `consents`) and Remove.

## In Settings

An identity's Extensions (`settings/IdentityExtensions.tsx`, 4a–4k): main's list under settings' switches
(`settings/extension-rows.ts`, tested), "Agents can use it" asked first (`AgentAccessDialog`), adding rows
from `progress`, Add extension (store, link, folder) → `ExtensionConsentDialog`, `RemoveExtensionDialog`; words:
`../../shared/extension-copy.ts`. The store and Options open in the session Settings came from (`leaveForSession`).
