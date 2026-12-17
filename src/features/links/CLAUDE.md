# Links

Links in the chat thread, the message box and the editor's documents (`src/renderer/src/editor/CLAUDE.md`): how they
read (the site's icon), where a click opens them, and the card on a link.

## Behaviour

- `ChatLink` is every link of the thread: agent answers through `MarkdownContent`, URLs in the user's own messages
  through `linkify` (`TranscriptItems`); not the composer, chips or `PageLink`. Only http(s) links open (`isWebUrl`);
  other hrefs (mailto, relative) do nothing.
- The user chooses where a click goes (Settings → Browser → Open links in): the main browser (the computer's default,
  `system.openExternal`) or Renshi's, on Private or an identity. ⌘/Ctrl-click is the other one: with the main browser
  chosen, a new tab in Renshi's browser at hand (`browserNewTab`). `link-places.ts` decides, for the click and the card.
- `LinkBrowsersContext` (core's `lib/link-browsers.ts`) gives a link Renshi's browsers, ready to open: `Chat` provides it
  (no browser for "No profile": the main one, whatever was chosen) and `WorkspacePanel` for documents and Notes. Never
  import the browsers feature here: the apps' frame bundles these files. Without it (an app's page, the Marketplace)
  links open in the main browser and the card has no settings.
- `useOpenChatLink` opens an address as a plain click would, for a link in the chat that is no `ChatLink` (a page shown
  there asked).
- A link installed apps know (their manifests' `pages`) opens in the first of them on a plain click, in a tab of the
  workspace named after the link's words until the page says; ⌘/Ctrl-click stays the other browser. `useLinkApps`
  (`AppLinksContext` in core's `lib/app-links.ts`) gives them: `SessionView` provides it around its chats
  and its workspace (documents, Notes; `useAppLinks`, apps feature), not to an app's page (its own frame) nor the
  Marketplace. `openLink` is the click everywhere. `targets` is asked by every
  link at each render: keep it cached, its object the same until an answer changes.

## The link card

- Resting on a link 500 ms or right-clicking (Shift+F10 / the context-menu key) opens the same card (LinkCard.tsx:
  `LinkCardPopover`, its timers in `useLinkCard`): the URL when the link's words are not the URL itself (two lines at
  most), Open in ‹app› for each app that knows it (the installation's name after it where the app has several), the click's
  browser then ⌘-click's (the default's name asked of the OS each time a card opens; Renshi's with its identity when
  links open there), Open in ▸ (a submenu: Renshi's Private and identities, then every installed browser), Copy link,
  and last Link settings…. The first row is the plain click: it says Click, and takes the keyboard. Up and down arrows
  walk the rows.
- Where the owner gives them, Edit link (`field` is what it puts in the card's place) and Remove link follow, and Save image here (`onSave`) for media of the web. A link to a
  file (`onOpenFile`) has Open alone before Copy link, and no settings.
- A hover card never takes focus, closes 300 ms after the pointer leaves link and card, and is ignored by
  `useOverlayOpen` like a tooltip (`data-overlay-ignore`, so Renshi's browser stays live). A right-click one stays until
  an action, an outside click or Esc and holds the overlay (`useOverlayHold`).
- The card's contents mount only while it is open, so the browser list (`useWebBrowsers`) is read then, not per link.

## Site icons

- A link an app knows starts with the app's logo in the same box (`LinkIcon`); its site's icon is never asked for.
- In the message box (`MessageLinks` in core's `chat/composer/message-editor.ts`, decorations only: the text sent stays
  plain) a URL (same `linkify` rules) reads in `info` with its site's icon in front, a globe until it arrives or when
  there is none, asked 400 ms after a link's site stopped changing. Sent links look the same (`LinkFavicon`).
- `linkIcon` (link-icon.ts) is that icon as plain DOM, for an editor's widget (the message box, documents, Notes).
- Security: a link's `author` decides whether the site may be contacted (`mayAskFavicon`). `user` (the user's
  messages) fetches; `agent` (answers) only fetches sites the user gave in Settings (environment URLs), else shows an
  icon only when it is already cached, else a globe. Fetching for every agent link would let a prompt injection leak
  data through a made-up subdomain the moment an answer shows.
- For the same reason an image in an agent's answer is a `ChatLink` to it (an image icon, its alt text, else its
  address), never an `<img>`: `MarkdownContent` shows images only with `images` (apps' `@renshi/ui` wrapper, the
  Marketplace's READMEs: their authors' text). The CSP keeps `img-src https:` while apps share the window (Linear's
  files); drop it with the apps' isolation.

## Seams

- `shared/`: the IPC contract `linksContract` (`window.api.links`). `isWebUrl` and `normalizeUrl` stay core
  (`src/shared/core/links.ts`): core's browser, page menu, projects, settings and `system.openExternal` use them.
- `main/linksHandlers`: main's side of the contract. The browser catalog is open-in's (`webBrowsers`,
  `defaultBrowserName`, `openUrlIn` from `features/open-in/main`, passed in by core's `index.ts`).
- `main/favicons.ts`: `faviconFinder(fetcher)`: the home page's `<link rel="icon">` (`iconLinks`: small sizes first,
  then SVG, then page order), else `/favicon.ico`, asked of the site itself without cookies, at most 256 KB of HTML and
  200 KB of icon, type from the header else the first bytes (`sniffImage`), returned as a data URL (so a site's icon
  never loads straight into the window, though the CSP still allows `https:` images), cached for the launch (the 500 origins asked last), a miss for 5 min. `main/electron.ts`
  builds `favicon` and `webGet` on Electron's `net.request` (its `net.fetch` rejects a manual redirect): the only file importing
  Electron.
- `webGet(url, { headers, signal })`: a GET for another feature (media added to a document, injected by core's
  `index.ts`), null when the site leads where it may not. Both go through `checkedGet` (`main/web-get.ts`).
- The site asked may be anything (a dev server on localhost gets its icon), but no redirect (5 at most, followed by
  hand) or declared icon may take a public site's answer to a loopback, private or link-local host (`isPrivateHost`).
  Only the address as written is checked: DNS rebinding is not covered (accepted).
- `renderer/`: `ChatLink`, `LinkCardPopover`, `openLink`, `useOpenChatLink`, `LinkFavicon`, `useFavicon`, `useWebBrowsers` / `useDefaultBrowser`, `linkify` and
  `originOf` (links.ts), the window-wide icon cache (`favicons.ts`: `loadFavicon`, `knownFavicon`, `FALLBACK_ICON`,
  also read by `linkIcon`), `linksClient`. The apps' frame swaps
  `use-favicon.ts` for its own, so what is not React sits in other files (`favicon-rule.ts`).
