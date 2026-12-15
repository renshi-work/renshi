# App pages in a session's workspace

An item an installed app can show (a Linear issue, an Azure DevOps work item) opens in that app, in a tab beside the
session's chat: from a link in the chat, from an app item's chip, or by the agent when the user asks to see it. Before,
a link could only go to a browser, even with the app open next to it, and a chip left the session.

The design (17 boards: the stories, the link card, the tab's states) was agreed with the product owner before this plan.

## Decisions

What the user sees:

1. **One workspace tab per item**, a pill in the row the session has today. No tabs inside an app.
2. **A plain click on a link an installed app knows opens the app.** The card lists, in order: Open in ‹App› (Click), Open
   in ‹default browser›, Open in Renshi's browser (⌘/Ctrl-click, formerly "Open in Renshi"), Open in ▸, Copy link. The link
   shows the app's logo instead of its site's icon. A link no app knows stays as it was.
3. **The agent opens a tab only when the user asks to see something**; otherwise it gives the link.
4. An item already open is shown, never opened twice, whoever opens it, also when a view's pill is on it now.
5. The tab looks like a view's: logo, name (the page's `setTitle`), × . Moving inside it stays in it; Back works.
6. Several at once ("show me the three stories"): a tab each, the first one shown.
7. "Add as view" keeps a page for good: a button in the app's row and the first entry of the tab's menu. Added to the
   session's own sessions, the tab becomes the view's. The menu: Add as view…, Copy link, Open in ‹default browser›, App settings.
8. Tabs last for the launch, as every pill does. A closed one is gone (a view stays in the + menu).
9. The user hid the workspace: the agent's tab joins the pills without opening it; the toggle and the pill carry the blue dot.
10. The same app installed twice: both listed, with the installation's name; a plain click takes the one whose connector
    the agent used for that item, else the first.
11. An item that cannot be loaded still gets its tab, named after the link: "This item can't be opened", Try again, Open in
    ‹default browser›; no Add as view.
12. The agent changes data through the app's connector, with its Allow / Ask, never by clicking in the page (the page's own
    requests use the user's key without asking). After a change the open pages of that installation refresh by themselves.
13. Nothing new in the chat: the tools show as any tool does.

How it works:

14. **The manifest declares the pages** (`renshi.pages`: name, `path`, `url`), matched by `shared/pages.ts`. One
    declaration feeds links, the agent's tool and the briefing. The SDK surface does not change: an older Renshi ignores
    the field.
15. **An item is its page and parameters**; any other page is its whole path (`appPageIdentity`).
16. **A page says its item is missing by throwing `new Response(null, { status: 404 })`** while it renders: plain React
    Router, nothing new in the SDK. The frame reports it (`missing`), Renshi covers the page.
17. The open pages are the window's (`renderer/pages/app-pages.ts`), per session and launch, like the pills. A tab's key
    is `app:page:<id>`, its history's slot the same id.
18. Main tells the window two things: `openPages` (the agent's tool) and `connectorUsed` (a connector call ended: what
    wrote refreshes; the item links in its answer say which installation a link belongs to).
19. The window tells main which app page is on screen (`pageShown`), for "this one".
20. The tools, on the `settings` server (every chat with a profile, as the connectors): `open_app_page` (an installation,
    and up to 10 pages, each a web link or a path) and `current_app_page`. Opening a page changes nothing and asks nothing.

## Parts

| Part | What | Where |
|---|---|---|
| Foundation | matcher, contract, seams | `shared/pages.ts`, `shared/contract.ts`, `workspace/tab-entry.ts`, `lib/app-links.ts` |
| Declarations | manifest check, the included apps' pages and 404s, the `build-app` skill | `main/build/manifest.ts`, `resources/apps/vqa/*`, `src/features/skills` |
| Frame | `missing`, the cover, a quiet refresh, `connectorUsed` | `frame/runtime`, `renderer/host`, `main/connector` |
| Tabs | the store, the tab, its menu, Add as view, chips, "on screen" | `renderer/pages`, `workspace/` |
| Links | the card, the click, which installation | `src/features/links`, `renderer/pages/use-app-links.tsx`, `SessionView` |
| Agent | the two tools, the briefing | `main/page-tools.ts`, `main/briefing.ts`, `src/main/tools` |

## Not in this plan

- Tools an app's own `server.ts` gives the agent, with the same Allow / Ask.
- A form prefilled by the agent (`/new?title=…`).
- The agent driving an app it builds, to test it.
- A refresh after a change made through the agent's own connector (one Renshi does not proxy).
