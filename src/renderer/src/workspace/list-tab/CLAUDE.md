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
  `renderList` replaces the flat rows (the test tree, `ItemTree`, Files' `FileList`).
- `listHidden` sets the rail aside, still mounted: the item is not mounted again, and the rail comes back as wide as it
  was. Not applied while stacked.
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

## Where the list sits (Artifacts, Uploads, Files)

- `HideListButton`, the last button of the list's own header, hides the list in one click (an older "on top" choice
  reads as the side). Hidden, the open file's header starts with `ShowListButton` (its `leading`). No button under
  500 px, where the list stacks (`STACKED_BELOW`), nor for a lone document, which has no list.
- `list-layout.ts` (pure, tested) decides: `listLayout`, and `listToggle`, what ⌥⌘L / Ctrl+Shift+L, the View menu and the
  palette's row do: hide the list, or show it again. `use-list-layout.ts` keeps the choice for every session: one for
  Artifacts and Uploads (`renshi:list-layout`, "tree", with ":hidden"), Files' own (`renshi:files-list-hidden`).

## Trees

`TreeRow` (28 px, 14 px a level, 13 px names, its marks at the end) and `useTreeKeys` (one tab stop, arrows, Home / End,
type-ahead, ↵; the moves are `tree-keys.ts`, pure and tested; a row that leaves gives the focus to the next) make every
`role="tree"`: `ItemTree` here, `FileTree` in Files. `RowTooltip` has the path of a name that is cut, `TreeMenu` is the
right-click menu of all the rows, and of the room around them with a `blankMenu` (Files: it covers the scroll area).

`NameField` is a name typed in place (Files and Artifacts: a rename, a new entry), as a row's name (`TreeRow`'s
`editing`) or `FileHeader`'s last segment: Enter takes it when `validate` lets it, Esc cancels, leaving takes a valid
change; the reason under it; a refusal from main keeps the text. It keeps its events from the row and the tree.
`nameSelection` selects a file's name up to its extension.

Search (Artifacts, Uploads): `ListSearch` heads the list (Files' field: Esc clears, ↓ to the first hit, ↵ opens it);
`findItems` ranks item titles and the files of listed folders by name (`mentionRank`, never a folder inside), and
`ItemTree`'s `found` shows the hits as flat rows (name in bold through `FoundName`, `foundParts` as in Files, where it is
after it, cut first). The query lives in the panel (`useItemSearch`).

The keyboard never stays on what went away (`focus-list.ts`): Back and "Show the list" give it to the list's row, hiding the
list to "Show the list".

## The item tree (Artifacts and Uploads)

`item-tree.ts` (`openPathOf`, `pathInFolder`), `ItemTree`, `ItemMarks` and the search are shared by those two tabs; how each uses them: `src/features/agent-artifacts/renderer/CLAUDE.md`, `src/features/uploads/CLAUDE.md`.
