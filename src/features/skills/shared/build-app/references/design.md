# Making an app belong in Renshi

How an app looks. What its pages do and in which order is `ux.md`. An app always looks like Renshi, also when the user names another style: say so in a word and give them what their request is about (the content, the layout, the density).

Renshi is plain and quiet: neutral greys, colour only where it means something, no decoration. An app should look like a screen Renshi always had.

## Two rows, then the page
- Renshi draws its own row above every page: the app's icon and name, Back, Forward, Reload, the page's path, Add as view, ⋯. It is the same for every app; you never draw it or anything like it.
- Under it, the page's own controls go in one `AppToolbar` (same height and edges in every app): tabs, search, filters, display options, previous / next, a breadcrumb, the page's actions. Only when there is something to put there; a page with no controls starts with its content.
- **Never a back arrow, never a refresh button**, in the toolbar or in the page: Back and Reload are in Renshi's row, and Esc goes back from a detail page.
- No page title: Renshi's row names the app, `setTitle` names the page for its view. A breadcrumb (`Team › ENG-12`) or a count in the toolbar is enough.

## A page per path
- Each page is a route, and what it shows comes from its path and query: the user can save it as a view, and it comes back the same.
- What changes the page in place (a filter, a tab, the sort, the search, the previous / next item) replaces the path; opening something pushes a new one. The user's Back then does what they expect.
- Opened straight at its path (a view, a link), a page works: it loads what it needs itself, and its Esc / "back" goes to its parent page when there is no page to go back to.

## Frame
- Under the toolbar: `ViewLayout` with the content in `ViewLayoutContent` (padded), a sidebar in `ViewLayoutSidebar`. Never put content straight in the page: it would touch the pane's edges.
- Use the width the user has. A list with filters: sidebar + list. Many columns of data: a table. Stages: a board of columns. Do not center a narrow column in a wide pane, and do not cap the width unless it is a long text (`max-w-prose`, a detail page's `max-w-3xl`).
- Design for a pane from about 600 px to 2000 px: let rows truncate, keep the toolbar to one row (a search narrows, labels drop to icons with `aria-label`), give boards a horizontal scroll (`overflow-x-auto` with fixed-width columns, `w-72 shrink-0`).
- **The pane's width, never the window's**: `sm:`, `md:`, `lg:` follow Renshi's whole window, so in a narrow pane they give the wide layout. Put `@container` on a parent and use `@lg:` (512 px), `@3xl:` (768 px), `@5xl:` (1024 px), `@7xl:` (1280 px) on its children. Never measure the page in JavaScript to choose a layout: the choice changes what was measured, and the page can switch back and forth forever.

## Colour and type
- Only Renshi's tokens: `text-foreground`, `text-muted-foreground`, `bg-muted`, `bg-card`, `border`, `text-destructive`, `text-success`, `text-warning`, `bg-accent`. Never a palette colour (`bg-blue-500`), a hex value, `bg-white` / `text-black`, a `dark:` override, inline `style`, or a font.
- Sizes: body `text-sm`, secondary text `text-xs text-muted-foreground`, a section title `text-xs font-medium text-muted-foreground`. No text larger than `text-base` except one key number in a summary card (`text-2xl font-semibold tabular-nums`). A detail page's item title: `text-base font-semibold`.
- Numbers that line up: `tabular-nums`.
- Charts: the `--chart-1` to `--chart-5` colours, through `ChartContainer`'s `config` (layouts.md, recipe 7).
- Colour carries meaning only: priority and status through `Badge` variants (see components.md), a session's state through `StatusDot`. Everything else stays neutral.

## Spacing
- `flex` / `grid` with `gap-*`; never `space-x-*` / `space-y-*`. Rows `gap-2`, groups `gap-4` to `gap-6`. Square sizes: `size-4`.
- Lists: `Item size="sm"` rows in an `ItemGroup`, or a `Table`. Keep rows one line plus an optional muted second line.

## Words
- No helper text, no explanations under headings, no "Here are your tickets". Labels of one or two words. Sentence case.
- Empty states: an `Empty` with a short title ("Nothing in review"); when filters hide everything: "No match" + a "Clear filters" button (back to the plain path).

## States
Every page has all four, and you check each one:
- Loading: `Skeleton`s shaped like the content, only when there is no data yet.
- Error: an `Alert variant="destructive"` with the API's own message.
- Empty: an `Empty`.
- Missing settings (a `setup` app): an `Empty` naming what to fill.

## Interaction
- Every item: Start (`startSession`) as a ghost `size="sm"` button at the row's end; Open (`openUrl`) and the rest in a ⋯ `DropdownMenu` with `AttachToChatMenuItem`. In a reading list (`page-reader.md`) they are on the open item instead. The row drags to a chat (`draggable`).
- A row opens its item's page on click (push); its buttons stop the click from reaching the row (`e.stopPropagation()`).
- Keyboard shortcuts of a page (j / k, Esc) are `useCommands` keys (api.md): Renshi runs them only when no field has the focus and no menu or dialog is open, and lists them in ⌘K and on `?`.
- Hover and focus states come with the components; do not add your own (a whole row made of one `button` has none: `page-reader.md` gives its classes).
