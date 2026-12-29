# Rich tool results: images and MCP Apps in the chat

Status: every step below is built (2026-12-17), each in its own pull request. Investigated on `rc` at 8f34f25, 2026-12-16.

## Summary

- Today a tool's result is text only. An image becomes the word `[image]`, and a server's own interface is ignored.
- **Part 1** shows the images a tool returns. It works for any MCP server and does not need part 2.
- **Part 2** shows MCP Apps: the interactive page an MCP server ships for a tool, such as Mobbin's gallery of screens.
  This is a standard extension of MCP (SEP-1865, `io.modelcontextprotocol/ui`).
- Part 2 is proven on the case we want. Mobbin's real page, read through the signed-in claude.ai connector, rendered in
  Electron 45 under the security rules below.
- Order for part 2: Claude Code, then the connectors of installed apps (which covers all four agents), then Copilot and
  Codex.

## Decisions needed

| | Question | Proposal |
|---|---|---|
| 1 | Does an interactive result load at once, or after a click the first time a server shows one? | At once. The user added the server, and it already has the call and its result. The header names the server and the sites the page loads from. |
| 2 | Do images from MCP tools show in the conversation, or only in the opened tool row? | In the conversation, above the answer: 4 at most, then "+N". Images from the agent's own work (browser screenshots, Read, subagents) stay in the row. |
| 3 | What do users see it called? "App" already means something else in Renshi. | "Interactive result". |

Everything else below is a recommendation that can change in review.

Agreed on 2026-12-16: question 1 (at once) and question 2. Question 2 is only about tools that return images without a
page: a page comes fully formatted by its server. Also agreed: several results in one turn are tabs, not a stack.

## Design

https://claude.ai/artifact/3bhvmXWgCABrN6g5DSyQi3 (private), 2026-12-16. It adds to this plan:

- **Several results in one turn:** results of the same server share one frame, with a tab per call. A new result adds a
  tab and moves nothing.
- The header groups a site's addresses: Mobbin declares `mobbin.com` and `bytescale.mobbin.com`, and shows one.
- The frame appears when the call starts, and is at most 560 px high; a taller page scrolls inside it.
- A page that fails leaves its tool row in the frame's place, outside the fold.
- A link in a page opens directly, with no question (agreed 2026-12-16), as every link in the chat does today. See Links.
- The frame's height is saved with the result, so a reopened chat does not jump.

To prove before building the "pictures expired" state: Renshi cannot see inside the page. It may be able to notice the
page's failed image requests from main. If not, an old page shows its own broken pictures.

## What happens today

- The four runners reduce a result to text before the chat sees it: `contentToText` and `truncate` (6,000 characters)
  in `src/features/agents/main/runner.ts`. Copilot has its own path (`copilotToolResult`), where an image leaves no trace.
- A turn's tool calls fold into one closed line. A row opens to its Input and Output as text.
- A transcript is one JSON file per chat, rewritten whole after each change, and every chat is read at launch. So image
  bytes and large results must not be in it.

## Part 1: images

### What the user sees

| Image from | Where it shows |
|---|---|
| An MCP server's tool, called by the main agent | A row of thumbnails between the work and the answer, with the tool's name |
| An MCP server's tool, called by a subagent | Thumbnails in the opened tool row |
| Renshi's own tools (`browser_take_screenshot`, `check_app`) | Thumbnails in the opened tool row |
| Reading an image file (`Read`, `view`) | Nothing new: the row already names the file |

A click opens the image large, with arrows to the others. Space is reserved before an image loads, so the text does not
jump. Chats from before this change keep `[image]`: their images were never saved.

### How it works

1. A runner adds `images` (bytes and type) to `ToolResult`. `output` stays text: Send feedback sends it to Sentry, so
   image data must never go there.
2. `Chat.toolEnded` saves each image in `userData/sessions/<id>/tool-images/<content hash>.<ext>`. The transcript row
   keeps the file name, width and height only.
3. The window loads them through a new host of the existing scheme: `renshi-artifact://tool/<session>/<file>`.

Why that folder: it is outside the project, it survives a removed worktree, and deleting the session already removes it.
Names made from the content let a branched chat share the files of the first one. Deleting a chat removes the images no
other chat of the session uses.

Limits: PNG, JPEG, GIF and WebP only, recognised from the bytes and not from the declared type. Never SVG. A size limit
per image and a number per session; past either, the row says the image was not kept: 20 MB or 100 megapixels an image,
500 images or 500 MB a session (`src/main/sessions/tool-images.ts`).

### Per agent

| Agent | Where the image is | To check while building |
|---|---|---|
| Claude Code | The `tool_result` block | |
| Codex | `mcp_tool_call.result.content` | |
| Copilot | `result.contents` | `binaryResultsForLlm` can repeat the same images |
| DeepSeek | The ACP update's `content` | An early update can hold the image and the last one not |

Proven for each with its real CLI by `pnpm check:agents` ("gives a tool's image"): Claude Code 2.1.346, Codex 0.175.0,
Copilot 1.0.128, DeepSeek 0.3.0-rc.3, on macOS, with a small PNG from a server of ours. Not proven: what each CLI does
to a large image before it reports it.

## Part 2: interactive results (MCP Apps)

### How the standard works

1. The host tells the server it can show interfaces.
2. A tool names a page: `_meta.ui.resourceUri` = `ui://mobbin/search-screens.html`.
3. The host reads that page from the server and shows it in an isolated frame.
4. The host sends the page the tool's input and result. The page may ask for things back: open a link, change its
   height, call a tool.

### What was proven

| | Result |
|---|---|
| Mobbin through the claude.ai connector (Claude Code 2.1.346, SDK 0.3.326) | The page, its allowed sites and the full result were read, with no message sent to a model |
| Mobbin's page in a throwaway Electron 45 window, on its own scheme, with the CSP below and `ext-apps` 1.7.5 | The gallery rendered and set its own height, with no CSP error |
| The other agents, on the mock model and a small test server | See the table below |

Two things Mobbin taught us:

- Its page is 328 characters that load the real code from mobbin.com. So a saved page still needs the network, and it
  can change later.
- Its tool says image links expire after 30 days. An old gallery will have empty pictures. The images saved by part 1
  are then the fallback.

### What each agent allows

| | Claude Code | Codex | Copilot | DeepSeek | Connectors of installed apps |
|---|---|---|---|---|---|
| Tells servers it can show a page | With `CLAUDE_CODE_MCP_APPS_HOST=1` | Not in `codex exec` | With `enableApps` and `COPILOT_MCP_APPS=true` | No | One option to add |
| Says which tool has a page | `mcpServerStatus()` | Through a side `codex app-server` | Yes | No | Yes |
| Reads the page with the user's sign-in | `readMcpResource()` | Through a side `codex app-server` | Comes with the result | No | Yes |
| Full result | `tool_use_result` | `structured_content`, `_meta` | Yes | Text only | Yes |
| A tool call from the page | Yes, asks the user as usual | Yes, but asks nobody | Yes, but asks nobody | No | Yes, with our own Ask / Off rules |

All proven by running them. The last column first ran on a small copy of the connector's code; step E built it, and
`pnpm try` shows it with the fakes of Claude Code and Codex. Sign-in reuse
is proven for Claude Code only. For DeepSeek, only the connectors of installed apps can show a page.

`CLAUDE_CODE_MCP_APPS_HOST` is not documented and `readMcpResource` is marked alpha. Both can change in an update, so a
missing one must mean "show the normal row", and `pnpm check:agents` must test them.

### Where it lives

A new feature, `src/features/interactive-results/`. It does not extend `apps`: an installed app is code the user chose to
run, while this is a page from an outside server, so it must not be near the apps' keys, data or frame powers.

- `shared/`: the contract, the CSP builder, the limits.
- `main/`: reads the page, serves it, routes the page's requests. Each agent is one small source behind one interface:
  `page(tool)` and `call(tool, arguments)`.
- `renderer/`: the frame, its header, the bridge, the theme.

Three things move from `apps` to core first, because Electron has a single slot for each: the list of schemes, the
permission handlers and the frame navigation guard. Today's permission handler grants nearly everything to a frame that
is not an app's, so this is needed for safety too.

The bridge is `@modelcontextprotocol/ext-apps` 2.2.0 (MIT), pinned, behind one file. Since version 2 it runs on MCP SDK
2's `client` and `core` packages, installed as its peers; our transport still uses SDK 1's `Transport` type, which SDK 2's
matches. The MCP Apps wire is the same as 1.7.5's. We give it no MCP client, so that it forwards nothing by itself, and
we write its transport (about 40 lines): the package's own checks neither the sender's origin nor the size, and logs
every message.

### Security rules

The page is untrusted. Each rule holds whatever the server sends.

- **Its own scheme and origin**, one per server and chat, served by main. No `window.api`, no access to the window or to
  another page. No popups, dialogs or downloads.
- **CSP from what the page declares**, sent as a response header: `default-src 'none'`, and only the `https` and `wss`
  sites in `_meta.ui.csp`. Wildcards only as `https://*.site.com`; anything malformed is dropped.
- **No permissions** (camera, microphone, location, clipboard). Mobbin asks for the clipboard, so its Copy button will
  not work in the first version.
- **A border and a header drawn by Renshi**, naming the server, so a page cannot pass for Renshi.
- **Only the load Renshi starts.** The page cannot navigate, itself or the window.
- **Limits** on the page's size, its height, its messages per second and the number of live pages.
- **Any failure shows the normal tool row.** Never an empty box.

Accepted: a page can still send data out over WebRTC, which Chromium offers no reliable way to block. It only ever gets
its own tool's input and result, which its server already has. We send it no path, session name or user name.

### What the page may ask

| Request | First version |
|---|---|
| Change its height | Yes, up to a limit |
| Follow the theme and width | Yes |
| Open a link | Opens directly where the user chose (Links, below); `http` and `https` only, one link per real click in the page, never by itself |
| Call a tool of the same server | Only where the user is asked as for any tool call |
| Read another `ui://` page of the same server | Yes |
| Write a message | Puts a draft in the message box; never sends it |
| Add to what the agent knows | No |
| Go fullscreen | No, always inline |

For Claude Code, a page's tool call needs the capability `mcp_call_check_permissions_v1`. An older version (2.1.311)
ignored the check and ran the tool **without asking**. Without that capability the page shows and its tool calls are
refused. Codex and Copilot never ask either, so there Renshi must ask by itself before the call, or refuse.

### Links

The user chooses where links open. One choice for every link of the chat, not only those of interactive results:

- **Main browser** (today's behaviour, the default), or **Renshi's browser**, with the browser identity to open it on, or
  Private.
- A ⌘/Ctrl-click on a chat link does the other one. The card on a link still offers every browser. A server's page only
  tells us the address, so a click there always follows the choice.
- Opening a link on an identity does not give the agent that identity: the browser has no driver, and an identity not
  given to the project stays invisible to the agent.
- The agent may not change this setting: it decides which sign-ins a link meets.
- It is one row and one menu in Settings → Browser, "Open links in", for the whole app. The card on a link also lists
  Private and the identities under "Open in", and ends with "Link settings…".
- On an identity, a click opens a new tab in the session's browser on it, or opens one, beside the chat.
- When the identity is deleted, links fall back to Private, and the setting says so until the user picks again.
- A chat with "No profile" has no Renshi's browser: its links always open in the main browser.

An installed app that knows a link still opens it first, as today.

### In the conversation

- The interactive result is its own block, above the answer, never inside the folded work. Inside, it would reload each
  time the fold opens, the turn ends or the next call starts.
- The tool row stays in the fold with its text.
- When a page shows, the same call's images do not show again as thumbnails.
- Two chats of the same session keep their pages alive. Opening another session removes the page; coming back rebuilds
  it from the saved input and result. **The tool is never called again.** What the user did inside the page is lost.
- The page and the full result are saved beside the images, not in the transcript. Reading them needs a running agent,
  which an old chat does not have.

### What changes in the connectors

- Tell the vendor's server that we can show pages (`new Client` in `connector.ts`).
- Stop offering the agent the tools a server reserves for its page (`visibility: ['app']`). The standard requires it,
  and today they are offered.
- Match a call to its row. Claude Code and Copilot send the call's id; Codex and DeepSeek need a match on the server,
  tool and arguments. Proven by `pnpm check:agents` with Claude Code 2.1.346 (`claudecode/toolUseId`), Copilot 1.0.128
  (`com.github.copilot/toolCallId`), Codex 0.175.0 and DeepSeek 0.3.0-rc.3 (no id: Codex's `_meta` names its own call,
  not the row's).

## Build order

Each step is one PR into `rc`, with its tests and its `CLAUDE.md`.

| | Step | After |
|---|---|---|
| A | Images in tool results (part 1). #87 | The design |
| B | Core owns the schemes, permissions and navigation guard. No visible change. #88 | Nothing |
| C | The frame: scheme, CSP, bridge, limits, theme, tested with a page of our own. #91 | B |
| D | Interactive results with Claude Code, shown in the conversation | A, C |
| E | Connectors of installed apps, for all agents | D |
| G | Where links open: the setting, for every link of the chat. #92 | The design |
| F | Copilot, then Codex | D |

A and B touch different files, so two subagents can build them at the same time, each in its own worktree. C can start
as soon as B is in. E and F can also run together. Before A and D, the design: thumbnails, the large view, and the interactive
result in every state (loading, shown, tool question, failed, offline, dark).

Codex may end up better served by running chats on `codex app-server` instead of `codex exec`: `exec` never tells servers
it can show a page, so a server that offers pages only on request will not. That is a larger change with its own plan.

## How we check it

- **Unit tests:** the CSP builder with hostile input, the image recognition, each runner's result, deleting a chat and
  branching one, the visibility filter.
- **`pnpm check:agents`:** a small MCP server with one page, on the mock model, for each agent. It also checks that a
  refused tool call from a page never reaches the server.
- **`pnpm try`:** fake agents only. A page that loads, resizes, opens a link and tries to escape (navigate, open a
  window, read the parent); a switch of chat and of session.
- **By hand, once:** Mobbin through Claude Code.

## Not proven yet

- Windows and Linux.
- Servers started as a local command (stdio), and sign-in reuse for Codex and Copilot.
- Claude Code versions between 2.1.326 (our minimum) and 2.1.345.
- What else `CLAUDE_CODE_MCP_APPS_HOST=1` changes in Claude Code.
- Pages that need `unsafe-eval`: refused at first, as the standard's default does. Some servers' pages may not work.

## Sources

- The standard: https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx
- The closest code we have: `docs/adr/0007-app-pages-run-in-their-own-frame.md`, `src/features/apps/frame/CLAUDE.md`
