# Command palette

⌘K, and the bolt in the sidebar's foot. One field, one list (Linear DUC-1490): before anything is typed, the opening
groups; from the first letter, one ranked list without groups. Everything it lists is already in memory: no spinner.

- `commands.ts` – `SHORTCUT_COMMANDS`, a record over every `SHORTCUTS` id: a new shortcut fails typecheck until it has a
  row here (icon, area, when it applies) or is marked as built elsewhere. `rows.tsx` builds all the rows
  (`paletteRows`), the Open group (`openRows`: the workspace's `launchItems`, so the + menu's list and order), the
  opening groups (`openingGroups`) and what a text nothing matches becomes (`messageRows`; never "No results").
- A row's id is kept in the recent picks (`recent.ts`): stable, never reused for something else. A pick whose row is gone is skipped.
- `rank.ts` – the order while typing: how well the name matches, then picked lately, then the focused part, then
  sessions that wait, then the kind; ties keep the order `paletteRows` gives. The design's examples are
  `rows.test.ts`: change the ranking there first.
- `focus.ts` – where the keyboard was when the palette opened, read before it takes the focus; main says when that was
  a browser's page (`{ type: 'palette', page: true }`). It decides the context line, "This tab" and the ranking.
- A command's name starts with what it does ("Open changes"), as in the menus and Settings → Keyboard shortcuts.
- A row that cannot run here (`unavailable`: an app's view outside a repository) is found by typing only, greyed, saying
  why in place of its keys.
