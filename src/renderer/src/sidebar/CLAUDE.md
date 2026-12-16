# Sidebar

The app sidebar, after T3 Code's: a list of what needs the user, not a folder tree. Decided in the "Renshi Sidebar
Redesign" v2 (9 Dec 2026): no project groups, no chat rows, no counts, branch, agent or pull request on a card, no shortcut printed at rest (⌘1–9 show in the slot only while ⌘ / Ctrl is held: `useKeyHints`, `sessionShortcuts`).

- `AppSidebar`: the title-bar row (the hide toggle), `SidebarViewsRow` (the Notifications bell, the Routines alarm clock, then every view
  placed in the sidebar as its app's logo, each named in a tooltip after 0.1 s; it wraps, no overflow menu; drag or ⌥← ⌥→ reorders), then one line: the
  search field, `ProjectChip` and New session. Under it the cards where it is the user's turn, then Working and
  Settled at the bottom of the list area (each remembered open or closed in `PREFS`; Settled closed by default, 20
  cards at a time), then `SidebarFooterBar` (the Connect notice, Settings, the command palette's bolt, Feedback when the build can send it, the update button). An empty list
  shows `ListEmpty`: no project yet, no session in the project, all settled, no search result.
- The groups and their order are `sidebarSessions` (`lib/sessions.ts`): waiting sessions pinned on top, then by
  `activityAt`, which does not move while an agent writes. ⌘1–9 and previous / next follow `orderedSessions` (the
  list then Working, of the chip's project); the palette finds every session but the one on screen, settled ones after the others at equal match.
- The session on screen always has its card (`sidebarCards`): its one card under a closed Working or Settled, an open
  Settled stretched to reach it, one more card when it is another project's (no number, the chip unchanged); not while
  searching. The sidebar scrolls to it once when it opens. A session being renamed shows the same way.
- `SessionCard`: two lines (`lib/session-card.ts`): avatar, project and the time on line 1, the title on line 2 (bold
  when it is the user's turn). No status icon or word: the word is the slot's tooltip; while working, a pulsing dot
  and the turn's length. An alarm clock before the time marks a session a routine started. `cardChat` is the chat the card speaks about and the one a click opens. Hover or keyboard
  focus swaps the time for Settle (or Unsettle); everything else is right-click (Shift+F10 too); rename is in place
  (F2, or double-click the title); "Deleting…" while the folder goes.
- The search field (`search-focus.ts` for its shortcut, `searchSessions`) reads titles, project names and branches,
  settled sessions included, under the chip's project; it offers Notifications, Routines or a view by its name first.
- Keys inside the list: ↑ ↓ through every `data-nav` element (cards, group headers, results), ← → on a group header,
  F2, ⌘⌫ / Delete (the Delete confirmation), Esc back to the field. App shortcuts stay menu accelerators.
- The chip's menu: search line, All projects and the projects (scrolling), then "No project" last (only while a
  session is there: no gear, pin or right-click; `showsNoProject`), then Open / Clone in a footer that stays. Cards
  and the chip name a session's place with `placeName` and show `NoProjectMark` (through `ProjectAvatar`) for it.
  Icon buttons here use the `sidebar` Button variant (a `foreground` tint, 8% hover, 12% on screen); the cards take the tint on hover, and the open one is a raised card (`card` surface, `sidebar-border` ring, `shadow-xs`).
- The project chosen in the chip is App's (`PREFS.sidebarProject`): New session preselects it. `SidebarToggle`, in a
  screen's title bar while the sidebar is hidden, shows a dot while a session needs the user (`needsYou`).
- The edge (`SidebarResizeHandle`, rendered once by App for the sessions and Settings sidebars alike): drag it between
  200 and 400 px (256 by default, `sidebar-width.ts`), double-click or Enter for 256, ← → by 16, Home / End. App keeps
  the width (`useSidebarWidth`, `PREFS.sidebarWidth`); a drag sets `--sidebar-width` on the wrapper once a frame with
  `data-resizing` (no slide) and saves on release. It is `app-no-drag` so it wins over the title bar's drag region.
