# The Marketplace and an app's page

Settings → Apps: the Marketplace (page id `apps`), then one page per installation with its logo (`app:<installation
id>`). Also from ⌘K ("Marketplace", each installation by name).

- The Marketplace: search, "Create app" (a new session page in No project, its message calling the `build-app` skill), "Add from link", ⋯ =
  look for updates, stop following a repository. One flat list of cards: apps with an update first, then the installed
  ones, whatever their source. A card opens the app's page; its one button is the next thing to do: Install / Update /
  Copy details after an update that failed.
- What is known of an app (`app-facts.ts`, shown by `AppFacts.tsx`): its source (Included with Renshi, Yours, not shared,
  the repository), its publisher and its license. The card's last line says the three; "Not reviewed by Renshi" follows
  the name of an app from a repository the user is not known to publish to (`AppListing.unreviewed`).
- `AppPage` is the same before and after install: the name (renames in place), the key's state, Update, Edit with the
  agent, Open, ⋯ (Change key, Share…, Make my own copy, Add another, Uninstall…), then the tabs it has: About (its
  README, source, publisher, license, version, what it needs) · Views (their projects changed in place) · Settings (the
  fields Renshi draws, or the app's `/settings` without Renshi's row, its pages under `/settings/` followed in place, others full window; `setup: true` makes an installation open there first) · Tools · Skills
  (`../skills/AppSkills.tsx`: each with its switch, opening as a page; `src/features/skills/CLAUDE.md`) · Version history.
- An app with `accounts` (Mail's mailboxes): the header says how many ("3 mailboxes", "No mailbox yet" + Add; one refused
  or missing a key: "See mailboxes", its Settings tab) (`accounts-line.ts`). The app itself lists, adds and changes them on
  its settings page with Renshi's dialogs (`openAccountDialog`, `../install/AccountDialog.tsx`): no section above the tabs.
- An app in sessions only has no Open; a `single` one no Add another. An included one's About says "Made by Renshi" and
  "Comes with Renshi" as its version. Uninstall says what goes and stays from what it brings (`uninstallLine`).
- The tab is kept per app (`renshi:app-tab:<id>`, targets `tab:<id>` and `setting:<field>`, a row of Settings' search); from a card it opens on About
  (`FROM_MARKETPLACE`).
- Settings sidebar: a warning dot on an installation missing a key its app asks for, or whose key the service no
  longer accepts.
