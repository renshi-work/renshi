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
- An app's page on screen (features/apps' `pageOnScreen`, read with the focus): its groups first when the keyboard is
  there or it is the screen, after the chat's when the keyboard is in the chat (`pageGroups`, `openingGroups`); each
  row with its key, the last group ending with "‹App›'s keyboard shortcuts". Typed, their grey words say where they act
  ("Mail · this conversation"), area `page`. The context line: project › session › the page's title, or outside a session
  the app's logo, name › title. Picked, a page's command runs once the palette closed (`onCloseAutoFocus`), its frame
  given the keyboard first: a cross-origin frame's `focus()` works only while it has it.
- A command's name starts with what it does ("Open changes"), as in the menus and Settings → Keyboard shortcuts.
- A row that cannot run here (`unavailable`: an app's view outside a repository) is found by typing only, greyed, saying
  why in place of its keys. Greyed rows are `CommandItem`'s `unavailable`, not cmdk's `disabled`: the arrows reach them,
  Enter does nothing, and their words (or the group's foot, by `aria-describedby`) say they are unavailable.
- The new session page (App's `draft`, never `active`, so no session's rows): the context line is project › "New
  session"; it opens on Open (every row of its + menu, `launchItems` with the draft) then Start. Its browsers take the
  browser commands as a session's. What comes with the first message is `disabled`: greyed, never picked, no words or
  keys of its own; the group (and a typed list holding one) ends with `launchFooter`'s muted line (`groupFooter`). A
  greyed pick is not shown in Recent.
