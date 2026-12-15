# The list-tab shell

Every list tab (Artifacts in its tree layout, Captures, Downloads, Uploads, Test Cases, Test Results) is the same
pattern: the item list in a rail on the left, the selected item on the right. Build a new one from these pieces; a
browser shown is the one exception (it takes the whole workspace panel). Each tab's own rows and pages are in its
feature's CLAUDE.md.

## `ListDetail`

- Generic over `{ id }`. The rail's width adapts to the tab's width and, once dragged, is kept in localStorage, shared
  by every list tab (one key for the `wide` rail, one for the others); a double-click on the edge resets it.
- Only below 500 px is it stacked: the list fills the tab and an item opens over it with a back arrow. The list stays
  mounted underneath so its scroll and open folders survive.
- The first item shows until one is picked, unless a `placeholder` is given. `header` / `footer` frame the list,
  `renderList` replaces the flat rows (the test tree, `ItemTree`).
- Gotcha: its list has `contain-inline-size`, because Radix ScrollArea's `display: table` wrapper otherwise grows to
  the longest title and nothing truncates.

## Rows and pages

- `ListRow`: leading thumbnail or icon, title, a paperclip when attached (Sent shows only in the header) and the tab's
  badges, an optional middle line, facts and time, a chevron when stacked. It drags to the composer. Rows carry no
  actions.
- `DetailHeader`: back arrow or icon, title, badges, Sent, facts, the tab's own actions, Attach, then ⋯ with the tab's
  `menu` items (with icons), Show in the file manager and Delete; no ⋯ when there is nothing in it. Artifacts, Uploads
  and Downloads open files on the shared page instead (`src/features/files/CLAUDE.md`), with `PageDetails` under it.
- `DetailBody` is the scrolling column with the action's error on top; `DetailSection` a title with a count;
  `DetailFacts` label / value rows, empty ones dropped; `TechnicalDetails` the one fold, at the end of a page.
- No helper copy in empty states or under lists, and no `title` tooltips repeating a label.

## Tree or strip (Artifacts and Uploads)

`item-tree.ts` (`listLayout`, `openPathOf`, `pathInFolder`), `ItemTree`, `ItemStrip`, `ItemFileStrip`, `ItemMarks`,
`use-list-layout.ts` (the choice, shared by every session and both tabs) and `ListLayoutToggle` are shared by those two
tabs; how each uses them: `src/features/agent-artifacts/renderer/CLAUDE.md`, `src/features/uploads/CLAUDE.md`.
