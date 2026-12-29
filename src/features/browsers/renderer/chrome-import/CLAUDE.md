# Import from Chrome in the renderer

A Chromium browser's profile brought into an identity (the plan: `docs/architecture/chrome-import-plan.md`; the canvas
boards are named 1a–6e there). Main's side: `../../main/chrome-import/`; the contract: `../../shared/chrome-import.ts`,
reached as `chromeImportClient` (`../client.ts`).

## Where it shows

- Settings → Browser, beside New identity: `ImportFromChromeButton` (1a, 1e: "Import from a browser…" with several
  browsers). Once started, `BrowserSettings` opens the identity's page.
- The identity page, after Projects: `ChromeRow` (1b, 4, 4a–4e, 5, 6a–6d), mounted by `IdentitySettings`.
- A session's New identity… (1d): the last row of `NewIdentityForm`; `NewIdentityPopover` opens the dialog with the
  project (the new identity is given to it) and, once started, the identity's page (`onIdentityPage`, the workspace
  hook's `identitySettings`).
- None of them when `browsers()` lists no browser with a profile (1f); the row still shows an identity's past import.

## The dialog (`ChromeImportDialog`)

One dialog, a fresh flow per opening, the browsers read again each time (`store.ts`). `ProfilesStep` (2, 2a–2d) is
skipped when one browser has one profile; `ImportStep` (3, 3a–3i) reads `contents()` and holds Into (`IntoFields`: a segmented control, `Tabs` whose panels are the Name field
and the identity list),
the sign-ins (`SignInsList`) and the three kinds. Opened from an identity's page it is fixed to it (no Into row, 3d);
Bring over again is fixed to the record's profile too and passes the identity to `contents()` (6b). Start closes it.

## Pure and tested

- `sites.ts`: the ticks and rows: all history sites ticked (on Bring over again `fresh` ticked, `already` not), search
  filters the rows shown, All / None act on those only, hidden rows keep their ticks, Show more adds `more` unticked,
  Google's hosts never sent; Into's name refusal.
- `chrome-row.ts`: the row's words and buttons per record and progress (Cancel; Try again on a denied Keychain or a
  failed part; Bring over again; a fresh import when the profile is gone).
- `words.ts`: counts, dates ("Used on Monday", "3 days ago"), the button's label, when the profiles step is skipped.

## Rules

- No secret reaches here: hosts, counts and names only. The progress comes from the `progress` event and `progress()`.
- The browsers' marks, in their vendors' colours, are SVG files in `marks/` (the lint bans raw colours in markup); a profile's
  avatar colour is the browser's, kept in both themes.
- An extension that came from Chrome is not marked in Extensions: the record keeps no per-extension source.
