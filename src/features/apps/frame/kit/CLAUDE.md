# The frame's kit: RichTextEditor

`@renshi/ui`'s components as a page's frame runs them (`../CLAUDE.md`). This file: `RichTextEditor` (`RichTextEditor.tsx`,
TipTap loaded lazily into `rich-text-body.tsx`) and its toolbar (`RichTextToolbar.tsx`), the editor stack being
`src/renderer/src/editor/CLAUDE.md`'s.

## Pictures

- `imageSrc` goes through `picture-sources.ts` (`PictureSources`): `value`'s pictures asked before the editor shows,
  any later address once it appears (`LOADING_SRC` meanwhile).
- SDK 1.6 `pictures` (`rich-text-pictures.ts`): picture files pasted, dropped or picked (RichTextToolbar's button,
  `setHandlePictures`) are checked (`pictureRefusal`), handed to the app in base64 and shown before they go in; refusals
  and the app's rejections go to `onRefused`, else toasts. A drop is taken only when all its files are of `accept`, else
  left to the page. `<input type="file">` and file drops need no sandbox flag or CSP source beyond today's.
- In a chat's page the paste, drop or pick is the press for the calls that keep the pictures: `picturePress`, asked at
  once, gives a grant they name (`../press-grant.ts`). A drop from the computer gives the page no act: refused in plain
  words, as any want of a press (`NEEDS_PRESS`). The handle's `settled()`: no picture being added (`addingMedia`), no
  web picture being fetched.
- A paste's web pictures in an email's text (`webPicturesOnPaste`): with `pictures.web`, `rich-text-web.ts`
  (`WebPictures`) asks `picturePress` and `webPictures` in the paste's own task (main fetches them:
  `src/features/apps/main/server/web-pictures.ts`), shows "Adding…" (`ADDING_SRC`), keeps each as a pasted file through
  `pictures.add` and swaps its address (`swapPictureTr`, no undo step). One not kept stays at its web address, an empty
  frame (`EMPTY_SRC`), and `onWebPictures` hears it. The handle's `fetchWebPictures()` tries those again,
  `choosePicture({ replace })` puts a chosen file in one's place. Without `web` they are left out
  (`withoutWebPictures`), as before 1.6.

## Email text

- `mode="mail"` and `mode="signature"` claim ⌘B (`editor-keys.ts`). Mail keeps a signature block whole: `value` goes
  in through `signatureMarked`, comes out through `writtenSignature`. `signatures` gives the block's menu and the
  toolbar's Signature button (`setHandleSignatures`); `setSignature(id | null)` is one step of undo.
- `mode="signature"` reads `value` through `signatureInput` and writes `signatureOutput`; once read, `onFit` says
  whether the editor writes back the same layout (`sameLayout`, and no table `fixTables` had to mend). A paste reads
  `font` and `center` alike. The editor side: `src/renderer/src/editor/ask/CLAUDE.md`.
- Tests (Node): `rich-text-pictures.test.ts`, `rich-text-web.test.ts`, `picture-sources.test.ts`.

## Select

`select.tsx`: `@renshi/ui`'s `Select` keeps its open state and drops the close Radix makes on the window's `resize`
(`select-open.ts`): Renshi resizes the frame when it lifts it for the open list, which closed it at once (DUC-1600).
The opening press's release is judged from the trigger (`heldInPlace`): a tall frame's lift moves page coordinates.
An item-aligned list keeps its offset from its trigger, inside the viewport (`listShift`, a `translate` on Radix's
wrapper). It follows Radix Select 2.4.1's markup: the wrapper is moved only as a fixed child of `<body>`. Never
swallow `resize` itself: `page-box.ts` and `overlays.ts` need it.
