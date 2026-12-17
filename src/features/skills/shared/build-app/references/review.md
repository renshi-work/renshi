# Reviewing what you built

Do this after `check_app` is clean, on every page you made or changed. Look at the pictures as someone who has never seen the app, then fix and check again until a pass finds nothing. Do not tell the user it is ready before.

## 1. Look
`check_app` on each page, with `width` and `theme`:

| Pass | `width` | `theme` | Looking for |
|---|---|---|---|
| Their pane | none | none | what the user sees first; often about 500 px |
| Narrow | 600 | `light` | one row of toolbar, nothing cut off, the main action still there |
| Between | 1000 | `light` | where layouts switch: nothing squeezed, no label cut to a letter |
| Wide | 1600 | `dark` | the room is used: no lone narrow column, no line of text across the screen, no row whose two ends are a screen apart |

Open each picture and ask, in this order:
1. **Two seconds**: what is this page, and what do I do here? If the eye goes elsewhere first, weaken that.
2. **One main action**, easy to find, in words.
3. **Edges**: text and controls start on the same few lines; gaps inside a group are smaller than between groups.
4. **Truncation**: the part that tells items apart is still readable.
5. Nothing that the page would not miss. Remove it.

## 2. Break it
Real data is worse than the first page of it. Find these in the service's data, or put them in for a check (a local array in `data.ts`, removed afterwards), and look again:
- a title of 150 characters, a title that is empty, a name of one letter, an email or an address with no space to break at, a name in Japanese or Arabic, an emoji;
- 0 items, 1 item ("1 item", not "1 items"), several hundred;
- a missing picture, a missing date, a missing person; a date from last year;
- the request that fails (a wrong address for one check): the list's, and one item's;
- text someone wrote in HTML (`page-reader.md`, Someone else's HTML).

What usually broke, and its fix:

| You see | Fix |
|---|---|
| The last button pushed out of a row | `min-w-0 flex-1` and `truncate` on the text, `shrink-0` on the buttons |
| A long address running out of its box | `break-words`, or `[overflow-wrap:anywhere]` |
| Two toolbar rows, or a cut one | labels to icons with `aria-label`, the rest to ⋯ |
| Wide layout in a narrow pane | `lg:` follows Renshi's window: use `@container` and `@3xl:` (design.md) |
| Requests that never end, or a page that flickers, at one width only | a layout chosen from a measured width: container queries instead |
| A jump when the data arrives | skeletons with the same heights as the content |

## 3. Read the code once more
What a picture does not show:
- You cannot press anything, so follow each action in the code as the user would, key by key: typing fast in the search; an address typed, then Tab, then Send; a reply started, the item left and opened again; Send with a field missing; archive, then Undo.
- Each action: does it show at once, can it be undone or does it ask, what does it say when refused, is the typed text kept?
- Each page opened straight at its path, and Back from it.
- Every clickable thing is a button or a link, and has a name.
- Keys do nothing while a field has the focus.
- No `lg:`, `md:` in a page, no colour outside the tokens, no `Skeleton` while data is already there.

## 4. Say it
In your last message, one line on what you could not check (an action that would write to the real service, a state you could not produce). Never more than that.
