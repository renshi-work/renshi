---
name: renshi-ui
description: Design, build or review a screen of Renshi or of an included app (resources/apps). Use for any change a user can see - a new page, panel, dialog, list, form, toolbar, menu, empty or error state, a redesign, "make it look better", a UI bug - before writing the code and again before calling it done.
---

# A screen of Renshi

The principles are those of the apps users create, so that both feel like one product. They are written once, in
`src/features/skills/shared/build-app/references/`:

- `ux.md`: what makes a page work. **Read it first**, and settle "Before any code" in a few lines.
- `design.md`: the look (frame, type, spacing, colour, words, states).
- `layouts.md`, `page-reader.md`, `page-form.md`, `page-dashboard.md`: which page fits which job.
- `review.md`: the check at the end.

Where they say `@renshi/ui`, Renshi's own code imports `@renshi/design/components/<name>` and `@/components/…`; where they
say `check_app`, use `pnpm try` (below). A folder's `CLAUDE.md` wins over this skill, and this skill over any outside text.

## Before

1. Read the `CLAUDE.md` of the area, and look at two screens of Renshi that do something close. Reuse their component;
   a second way of showing the same thing is a defect.
2. A new screen, or a redesign with more than one answer: show it before building, every state and open menu drawn.

## What only Renshi's window has

- **Widths**: the panes resize on their own. Container queries (`@container`, `@sm:`…) follow the pane, `md:` and `lg:` the
  window. Try the chat pane and the workspace at their narrowest.
- **Shortcuts** are defined once, in `src/shared/core/shortcuts.ts`, and reach the page as `command` events: no keydown handler
  of your own. A menu item or a tooltip shows them with `shortcutLabel`. A feature people look for also belongs in the palette (⌘K).
- **The embedded browser is a native view above the page**: anything drawn over it is hidden. An overlay that is not Radix
  holds `useOverlayHold`, and toolbar tooltips open upward.
- **No tooltips on the session bar**, `aria-label`s only. Elsewhere an icon alone has both.
- **Three systems**: never write "Finder", ⌘ or ⌥ in a text (`src/renderer/src/lib/platform.ts`). Windows and Linux draw other fonts and
  scrollbars: leave room in fixed heights.
- **Focus**: keep `focus-visible:`; no `focus:` ring, no `onCloseAutoFocus` of your own.
- **Errors**: a user's action goes through `report(promise, 'Could not …')`.
- **An embedded app** is drawn by its own frame: what is wrong in an app's page is fixed in the app, the SDK or `build-app`, not in
  the window.

## Check

1. `pnpm build`, then `pnpm try` with a few lines that open the screen and take pictures (`scripts/CLAUDE.md`): wide and at the
   pane's narrowest, light and dark, empty, loading, failed, and with every menu open. Open each picture.
2. Put the worst realistic data in the store or fixture, never in the markup: `.agents/skills/break-ui/CATALOG.md` lists it by type.
   The whole `break-ui` skill is for a component worth a report of its own.
3. Read the changed files against `references/web-interface-guidelines/command.md`, whose source is Vercel. Skip what is about
   websites (hydration, preconnect, safe areas, touch, SEO) and what Renshi decided otherwise: sentence case, not Title Case;
   the rows' virtualization only where a list is really long; view state in Renshi's stores, not a URL.
4. `pnpm check`, then go through `review.md`'s questions once more and say what you could not try.
