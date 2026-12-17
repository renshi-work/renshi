# What an app can do, in ⌘K and on the keyboard

An app's page says what can be done on it right now ("Archive", key E, in "This conversation"). From that one
declaration Renshi runs the keys, opens ⌘K on them, draws the `?` sheet and lists them in Settings → Shortcuts. Before,
each app listened to keys by itself (Linear's J/K), Renshi's palette knew nothing of the page on screen, and nobody
could learn an app's keys.

Three smaller changes go with it, all asked by the Mail design: an **Attach to chat** button for apps, numbered
**steps** in a key's description, and an Install dialog without the Source, Publisher and License rows.

The design is the "Renshi Mail" canvas on claude.ai (row 8, Keys and ⌘K; Attach to chat in row 3; the Google steps in
row 1), agreed with the product owner on 2026-12-17. Mail itself is `mail-app-plan.md`, built after this.

## Decisions

What the user sees:

1. **⌘K opens on the page.** When the keyboard is in an app's page, or the page is the screen (a sidebar view, the full
   app), the palette opens on the page's groups, in the page's order ("This conversation", then "Mail"), then
   Renshi's own groups as today. In a session with the keyboard in the chat, the page's groups come after the chat's.
2. **The context line names the app and the item**: "Mail › Meridian arrival moved…" (the page's `setTitle`). In a
   session it stays project › session › and ends with the page.
3. **Every row shows its key.** That is where keys are learnt; no tip after a command run by the mouse.
4. **Typing ranks the page's commands with the rest.** Their grey words say where they act: "Mail · this conversation".
5. **The keys work on the page** while it has the keyboard, never while typing in a field or with a menu or dialog of
   the page open. A key is one key, with ⇧ or not (`e`, `shift+u`, `#`, `?`), or two in a row (`g i`, shown "G then I").
   Never ⌘, Ctrl or Alt: those are Renshi's.
6. **`?` opens the page's keys on one sheet**, drawn by Renshi, a column per group. The palette has a row for it too
   ("Mail's keyboard shortcuts").
7. **Settings → Shortcuts lists each app's keys** under its name and logo, after Renshi's. They are the ones its pages
   declared the last time they were open: an app never opened is not listed.
8. **Attach to chat** (`AttachToChatButton`): with chats in progress, its press lists "New session", then the chats
   (status dot, project); with none, it is a plain button that starts a session with the item. A toast names the chat,
   with Open. `attachToChat` with no chat on screen and none given starts a session too, instead of doing nothing.
9. **A key's description may have numbered steps** (`describeKeys` → `steps`, at most 6), drawn above its line.
10. **Install shows no Source, Publisher, License**: they are on the app's page. "Not reviewed by Renshi" stays.
    Make my own copy keeps them.

How it works:

11. **`useCommands(groups)`** in `@renshi/app` (SDK 1.3.0): `groups` is `{ title, commands: { id, label, icon?, keys?,
    run }[] }[]`, declared again whenever what is on screen changes. The hook's cleanup takes them back, so a hidden or
    unmounted page has none. `icon` is a lucide name; `id` is stable per command, across groups.
12. **The frame keeps the `run`s and sends the rest up** (`commands` op). The window runs one by pushing
    `{ type: 'command', id }` down. The ops parse the keys: a key with `mod`, `ctrl` or `alt` is dropped.
13. **The frame matches the keys** (`frame/keys.ts`), before relaying: on keys pressed in the page and on the ones
    Renshi relays down (Linear's J/K after a click in its row). A matched key is prevented, so it is never relayed up.
    Sequences wait 1 s for their second key.
14. **The window keeps the commands per frame place** (`renderer/commands/`): the list, the installation, the page's
    title, and whether the place is on screen and had the keyboard last. The palette asks it for "the page", Settings for
    each installation's keys (kept in `localStorage` per installation when declared).
15. **A palette row runs `{ type: 'app-command', place, id }`**, a new `PaletteCommand` that `dispatch` hands to the
    place's frame host. `PaletteFocus` gets an `app` area (place, installation) for the ranking.
16. **The chats a page gets grow**: `FrameState.chats` items gain `status`, `project` and `onScreen`; `attach` takes
    `chat: 'new'`. `AttachToChatButton` is drawn in the frame with `@renshi/ui` parts.
17. **`KeysDescription` gets `steps?: string[]`** in both of its types (`packages/app-sdk/src/types.ts`,
    `shared/apps.ts`); `keysDescription` keeps at most 6, each cut at 200 characters; `AppKeyFields` draws them.
    An app without a site key (an email and a password) is asked as soon as a plain value is typed, its `fetch`
    reaching nowhere; before, only an address in a site key started it.
18. **Linear moves its keys to `useCommands`** (list: J/K, ↵/O, /, S P A L M E; issue: J/K, Esc, S P A L M E), and drops its
    own key listeners. It proves the API and puts Linear in Settings → Shortcuts.

## Not in this

- ⌘-click on an app's item to open it apart (a tab or another way): later, once decided.
- Commands for the agent: they are the user's. The agent keeps the connector.
- Rebinding an app's keys.

## Steps

| Wave | What | Where |
|---|---|---|
| 1 | Commands: SDK, ops, frame keys, the window's store, `dispatch` | `packages/app-sdk`, `shared/frame.ts`, `frame/`, `renderer/host/`, `renderer/commands/`, `commands/dispatch.ts` |
| 1 | Steps and the Install dialog | `main/keys/keys.ts`, `shared/apps.ts`, `install/` |
| 2 | ⌘K, the `?` sheet, Settings → Shortcuts, key labels for sequences | `src/renderer/src/palette`, `settings/ShortcutsSettings.tsx`, `lib/shortcuts.ts` |
| 2 | Attach to chat: the button, the chats pushed, `chat: 'new'`, `attachObject` starting a session | `frame/runtime`, `AppFrame.tsx`, `sessions/start.ts` |
| 3 | Linear on `useCommands`; the build-app skill's `api.md`; CLAUDE.md files | `resources/apps/vqa/linear`, `src/features/skills` |
| 4 | `pnpm check`, `build`, `smoke`; the palette, the keys and Linear tried in the built app; review | |
