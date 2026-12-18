# An app's page in its own frame

The feature's fourth side (docs/adr/0007): the code of an app's page running in a cross-origin
iframe, `renshi-app://<holder>.apps.renshi/frame.html`, never in Renshi's window frame. Mounted by `renderer/host/AppFrame.tsx`
in every place a page shows (views, workspace tabs, Settings, full screen, Notifications, a preview and its
notifications).

- The frame has no `window.api` and imports no client (`@/lib/clients`, `renderer/client.ts`): ESLint refuses both
  here. It asks Renshi only over the port its parent posts first (`connect.ts`), with the ops of `shared/frame.ts`; the
  parent parses each with `parseFrameOp` and binds it to the frame's own app.
- `main.ts`: the port (`port.ts`), the focus request (`focus.ts`), then `runtime/page.tsx` on the parent's `start`,
  rendered in the same task (`flushSync`). Its first import is React Refresh's preamble. At load it warms the kit; a
  spare's `prepare {build, uses}` loads that build's code ahead (`runtime/build-code.ts`: the host modules it uses,
  `app.js`, `app.css`), so `start` finds it ready. A Vite build of its own (`main/frame-bundle.ts`, run by the renderer's
  build into `out/renderer/frame`; in `pnpm dev` a second dev server, `RENSHI_FRAME_DEV_URL`, that main proxies the kit
  host to) swaps the window modules reading `window.api` for `kit/` stand-ins (`FRAME_SUBSTITUTES`): the kit's Renshi
  components load unchanged.
- Geometry G1 (`geometry.ts`, both sides): the frame is window-sized, pulled back over its place; the page box sits
  where Renshi's place is (`page-box.ts`, insets applied once the viewport has the size they are for), with the text
  metrics the place inherits. `overlays.ts` reports the page's portals and toasts, held unseen until Renshi lifted the
  frame; `keys.ts` relays keys and the input modality, and turns Edit › Undo / Redo (`history`: the menu takes ⌘Z first) into the key on the focused element, sent back when no handler prevented it. `history-buttons.ts`: the mouse's Back / Forward over the page go up as `step`. Link chips (`kit/LinkChip.tsx`) ask Renshi their look and open.
- `commands.ts` (`PageCommands`): `useCommands`' declarations with their runs, sent up as `commands` (`frame-link.ts` runs
  the one Renshi pushes); `keys.ts` gives it each key the page left (pressed there or relayed down, in no field, no menu
  or dialog of the page open: `holdsKeys`), and a key it takes is prevented, never relayed up (`renderer/commands/CLAUDE.md`).
- `kit/editor-keys.ts` (`FrameEditorKeys`): Renshi's menu keys the frame claims while it has the focus (op `editorKeys`;
  `src/main/shell/CLAUDE.md`): the focused `RichTextEditor`'s (⌘B in mail mode, ⌘J with `ask`), else the page's (⌘J
  while it declares a screen context: Ask agent, claimed by `runtime/frame-link.ts`). The one path for both keys:
  pressed in the page, or sent down as `editorKey` (heard by `frame-link.ts`), it goes to the editor's claim first, then
  the page's. Nothing claimed: Renshi keeps the key (⌘J the terminal, ⌘B the sidebar). The parent takes a key sent down
  as the user's act for one op only (`renderer/host/frame-host.ts` `useKey`): ⌘J opens Ask agent or lets a write run,
  never both; ⌘B lets neither.
- `kit/RichTextEditor.tsx`: `imageSrc` through `kit/picture-sources.ts` (`PictureSources`): `value`'s pictures asked before
  the editor shows, any later address once it appears (`LOADING_SRC` meanwhile). SDK 1.6 `pictures`
  (`kit/rich-text-pictures.ts`): picture files pasted, dropped or picked (RichTextToolbar's button, `setHandlePictures`)
  are checked (`pictureRefusal`), handed to the app in base64 and shown before they go in; refusals and the app's
  rejections are toasts. A drop is taken only when all its files are of `accept`, else left to the page (its
  attachments). In `mail` mode, web pictures a paste brings are left out (`withoutWebPictures`). `<input type="file">`
  and file drops need no sandbox flag or CSP source beyond today's.
- In a chat's page the paste, drop or pick is the press for the calls that keep the pictures: `picturePress`, asked at
  once, gives a grant they name (`press-grant.ts`). A drop from the computer gives the page no act: refused in plain
  words, as any want of a press (`NEEDS_PRESS`). The handle's `settled()`: no picture being added (`addingMedia`).
- A missing item (`runtime/missing.ts`): a page that throws `new Response(null, { status: 404 })` goes up as `missing`
  (false once it is gone; nothing while an `<Activity>` hides it) and shows nothing, Renshi's cover being over it. A path
  no route matches stays "This page does not exist". Opened again (Reload, Try again, a `refresh`), it first drops the
  keyed answers no page reads (`QueryCache.forget`): a kept "not there" would throw before the page asks.
- `refresh` (the agent changed the app's data): `runtime.refresh()` with nothing remounted, so queries ask again with
  their data still shown. `reload` also remounts. Heard outside the `<Activity>`: a hidden page asks when shown again.
- Drags (`drag.ts`, events in `drag-events.ts`, both sides): Chromium delivers none between this frame and Renshi. Out of
  the page, Renshi lifts the frame over the window for the drag; each point over Renshi (the frame's empty body) and the drop
  go up, Renshi fires the events on its element there and answers the effect. Into the page, Renshi's `dragIn` is fired on
  the element at the point. Only text, HTML and a link's address cross; an item goes up as `AppItemData`, never with a
  source. A drop no handler takes puts its text in the field, as a native drop.
- `runtime/`: `@renshi/app` (`app-runtime.ts`) on a `PageLink` (`page-link.ts`), given by `frame-link.ts` over the port
  (`homeDir` comes with `start`; `useSetting` reads `FrameState.settings`, pushed on change; `api.onEvent`'s events are asked with `legacyEvents` while a listener is on).
  `page.tsx` = the memory router, the report (`location`, `leave`), Renshi's `navigate` / `reload`, `<Activity>` from
  `hidden`, the theme, and the app's CSS linked then pruned of Renshi's classes (`css.ts`; a re-emitted `.hidden` after
  vQA's `md:block` once hid vQA's sidebar). `useQuery`'s keyed answers: `shared-queries.ts` asks the parent's
  lease (`renderer/host/query-share.ts`), only structured-clone-safe answers cross. `kit/`: `@renshi/ui` (`app-kit.ts`).
- The parent is `renderer/host/frame-host.ts` (`AppFrameHost`): each op runs with the source it was made with.
- Main serves it (`main/frame-protocol.ts`, `main/frames.ts`): the kit (the built renderer) on `kit.apps.renshi` with
  CORS for app origins; per app (`frameHost`, a hash of its `appKey`, made known by `apps.frameUrl`) the page with its
  CSP (no inline script, no `connect-src 'self'`; no WebSocket for a preview the user did not allow: `frameCsp`), `app.js` (the
  build the window last got), `app.css` and the app's own files (`files/`, `fileUrl`: `../main/files/CLAUDE.md`). The page links the window's own stylesheet in CORS mode, so its rules stay readable. The window's CSP frames `renshi-app:`.
- Main's rules on the window are core's, for every kind of frame (`src/main/shell/frame-kinds.ts`): `appFrameKind`
  (`main/frame-protocol.ts`) says what is the apps' own (`stream`: a video plays and seeks). A page stays where Renshi put it and inside its origin, and gets
  only the clipboard and fullscreen; the kit's host has no frame. No `Origin-Agent-Cluster` header: it crashes Electron 45.
- The window runs `BlockingFocusWithoutUserActivation`: it applies only to sandboxed frames (or `allow=
  "focus-without-user-activation 'none'"`), so the app iframe must keep its `sandbox`; artifact iframes are not
  concerned (probed on Electron 45).
- `screen.ts` (`PageScreen`, SDK 1.6): `useScreenContext`'s latest mounted declaration, clipped, sent up as `screen`;
  its `item()` made on Renshi's `screenItem` (the chip pressed, Ask agent sending). ⌘J (`askKey`, the page's claim in
  `kit/editor-keys.ts`): Ask agent opens when the page declares a screen context and no editor with `ask` has the caret.
