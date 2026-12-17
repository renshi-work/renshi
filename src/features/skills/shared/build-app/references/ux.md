# Deciding what a page does

`design.md` says how an app looks. This page is about whether it works for the person using it: decide these before you write a component, and hold the result against them (`review.md`).

## Before any code
Answer in a few lines, to yourself and in your message to the user, then go on (it is not a question, never wait for an answer):
1. **Who and why**: who opens this page, how often, and the one thing they come to do ("clear this morning's requests", not "see requests").
2. **First look**: what they must know in two seconds. That goes at the top left, and nothing else is as loud.
3. **The main action**: one per page. It is the only `variant="default"` button; everything else is `outline`, `ghost`, or in a ⋯ menu.
4. **The shape**: the template that fits the job (the table at the top of `layouts.md`), not the one that resembles the API.
5. **What can be there**: none, one, hundreds, very long, missing, refused, failed half way. Write down what each shows.

## Hierarchy
- Rank what an item shows: one thing to recognise it by, one or two to decide on, the rest on its page. A row with more than four pieces of information is a table or too much.
- Make the important thing stronger by making the others weaker (`text-muted-foreground`, `text-xs`), not by adding colour, size or a border.
- Group by closeness first, then a title, then a separator, and only then a card. Never a card in a card.
- No more than about four choices side by side: the likely ones stay out, the others go in a menu. A list that can be long gets a search, not a longer menu.
- Words say what happens: "Send reply", "Delete draft", not "Submit", "OK", "Yes". The same thing has the same name everywhere.

## Acting
- **Answer at once.** Show the result before the service replies, put it back if it refuses, and say what was refused. A press that takes longer than a moment shows a `Spinner` in its button, which keeps its label and its width.
- **Undo over confirm.** What can be taken back (archive, close, move) happens at once, with Undo in its toast. What cannot (send, delete for good) asks once, in an `AlertDialog` that names the thing and the action.
- After an action, the next useful thing is there: the next item after an archive, the new item after a creation. Never an empty page or a lost place in the list.
- Every action has a place one can see. A shortcut, a right-click, a drag or something shown on hover is a second way, never the only one.
- Several at once (select, then act) only when people really treat many items; then the toolbar says how many are selected.

## Typing and forms
- Ask only for what is needed, in the order people think of it. Fill what you know (the likely project, today, the person being answered).
- A label over every field; a placeholder is an example, never the label. The right control: 2 to 5 fixed options `ToggleGroup`, up to about 15 `Select`, more `Combobox`, a date `Calendar`.
- Leave the button on. On submit, say what is wrong under each field ("Add a recipient") and put the focus on the first one. Do not complain while someone is still typing.
- **Nothing typed is ever lost**: not by a failed request, a Back, an Esc or a reload. Keep it with `useStored` (or the service's own drafts) and clear it when it is sent.
- Enter submits a one-line form; Mod+Enter submits from a `Textarea`. The first field has the focus when the page is for typing.

## Lists
- The order is by what matters to the user (late first, newest first), and the page says it when it is not obvious.
- Over about 100 rows: load pages ("Show more" with the total, or the API's cursor), never everything. Keep the place in the list when they come back.
- A search field keeps its own text and the path follows (`useSearchBox`, layouts.md): tied to the path directly, it loses keys. A search or a filter shows its result while typing, says how many, and one press clears it.
- Show when: today the hour, this year the day, else the date. Never a raw date from the API.

## States that get forgotten
Beyond loading, error and empty (`design.md`):
- **First use** and **all done** are two different empties: one offers the first step, the other says it is finished.
- **Partly failed**: one item or one number did not load. Say it there, the rest stays usable.
- **Stale**: after an error on a reload, keep showing the data with a small note, never replace it with the error.
- **Changed meanwhile**: somebody else closed it, or it is gone. Say so and offer the next thing.
- **Not allowed**: say who can, not just "403".

An error says what happened and what to do next, in the user's words, with the button that does it (Try again, Change key): `AlertTitle`, the service's own message in `AlertDescription`, the button in `AlertAction`, not after the text.

## Keyboard and accessibility
- Everything works with Tab, Enter and Esc: what opens on a click is a `Button`, a `Link`, or a `button` element, not a `div` with `onClick`. A row holding other buttons keeps one real control that opens it (its title).
- Pages people live in get j / k to move, and a letter for the one or two main actions, declared with `useCommands` (api.md) and shown in the button's tooltip with `Kbd`. Renshi never runs them while a field has the focus or a menu is open.
- An icon alone has an `aria-label` and a tooltip. A colour or a dot alone also has a word (`sr-only` is enough).
- The focus goes where the work goes: into the reply when it opens, back to the list when it closes.
- `h1` for the item's title, `article` for each message or comment, `time` for dates.

## Not this
- Numbers, charts or cards nobody asked for. Three large numbers over a list are only worth it when people act on them.
- Icons beside every label, a badge on every row, a colour per category.
- A dialog where the page has room: write the reply under the message, edit the field where it stands.
- Welcome texts, tips, descriptions under titles: if a control needs explaining, rename it.
- Motion, gradients, emoji, large headings.
