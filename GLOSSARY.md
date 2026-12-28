# Renshi

Renshi is a desktop app where a person works with a coding agent (Claude Code, Codex, Copilot or DeepSeek) on a project, with browsers, tests and files around the conversation.

## Language

### Sessions

**Session**:
One piece of work on a project: its folder, its **Chats**, its browsers and everything kept from them.

**Draft session**:
A new session whose first message is not sent yet: a page with its project, branch and environment still open to change, and nothing made on disk. Its workspace opens the project's views, site views, browsers (its own, kept at Send) and a read-only Files; the other tabs show, disabled, until the first message. Sending the message makes the **Session** in place; each project, and **No project**, keeps one unsent message.
_Avoid_: blank session (a real **Session** with no message yet, only for "Edit with the agent")

**No project**:
Where a **Session** that belongs to no project works (Create app, Edit with the agent): a folder Renshi makes for it alone, never a git repository, with no environment, branch or project settings; deleting the **Session** removes that folder.
_Avoid_: scratch, Apps

**Chat**:
One conversation with one agent inside a **Session**.

**Turn**:
One exchange in a **Chat**, from a message the agent gets to the moment it stops working.
_Avoid_: run (that is a **Routine**'s)

**Trace**:
One **Turn** as the user's own tracing tool shows it (Settings → Tracing): the turn, each model call and each tool call,
with their times. Sent only for the projects the user chose, never to the Renshi team.
_Avoid_: telemetry, log

**Queued message**:
A message the user sent while the agent worked; it goes out when the **Turn** ends, unless the queue is paused.

**Outgoing message**:
What the agent receives for one user message: **Catch-up notes**, the user's words with each **Attachment** marked in place, then each **Attachment**'s section.

**Catch-up note**:
What the agent is told, with the user's next message, of what changed since it was last told: the environment, variables, instructions, branch, other chats, connectors, browsers given or taken. A short fact is a sentence, a long one its new text. The start of a conversation is never rewritten (docs/adr/0010).

**Target branch**:
The branch the Changes tab compares a **Session**'s changes with: the one its branch was made from (in the project folder, the remote branch of the branch checked out, else the repository's default branch), unless the user picks another. A pull request keeps its own base.
_Avoid_: base branch (what the **Session**'s branch was made from)

**Settled**:
A **Session** taken out of the sidebar's list into its Settled group, by hand, when a pull request it saw open is merged or closed, or once it has been quiet for 14 days; nothing of it is removed, and a message brings it back.
_Avoid_: archived, done (Done is a **Chat** whose **Turn** ended while the user looked elsewhere)

**Settle**:
To make a **Session** **Settled**; never while one of its agents works, it needs the user (an approval, an answer, an error) or a queue holds messages. Its opposite is Unsettle.
_Avoid_: archive, delete (Delete removes the folder and the files)

**Job**:
A command Renshi runs for a **Session**, in its folder and with its variables (a **Test batch**'s Playwright, or an app's own command); it stops when the **Session** is deleted or Renshi quits. On another environment than the **Session**'s, an agent's job always asks first.
_Avoid_: run (a **Test run** is a verdict), task, process

**Mark**:
A **Session**'s folder as it was at one moment, kept to tell later which files changed since.
_Avoid_: snapshot, checkpoint

**Session request**:
Something the app asks one **Session**'s screen to do (show a tab or a browser, put words in the message box); it waits for that screen and is dropped when the user leaves the **Session**.
_Avoid_: command (a command comes from the menu, a shortcut or the palette; it may become a **Session request**)

### What a session keeps

**Attachable**:
Anything a **Session** keeps that can go into a message to the agent: a **Download**, an upload, a capture, a test batch, a reference to a file or an **Agent artifact**.
_Avoid_: Artifact (the code says `Attachable`; only persisted and wire names keep the old word: the session file's `artifacts` / `attached`, `artifactId`, `renshi-artifact://`, `artifacts:*` channels), attachment (that is an **Attachable** once it is in a message)

**Download**:
An **Attachable** that one of the **Session**'s browsers saved, by the user or by the agent.
_Avoid_: downloaded file, file download

**Attachment**:
An **Attachable** placed in a message to the agent.
_Avoid_: pill (that is only how it looks)

**Withheld attachment**:
An **Attachment** that does not reach the agent (a file too large or unreadable to copy); the message says so.

**Upload**:
An **Attachable** the user gives from their computer: a copy of a file, a folder or a long pasted text.

**Upload part**:
One file or folder inside an uploaded folder, attached on its own.

**Capture**:
An **Attachable** the user takes in one of the **Session**'s browsers: a **Screenshot**, an **Element comment**, a **Recording** or a **Clip**.
_Avoid_: comment (on its own)

**Element comment**:
A **Capture** pointing at one element of a page, with the user's words about it.

**Clip**:
A **Capture** of something on a page, added to the chat from the page's right-click menu: an image, or a selection of text with its pictures. It carries the browser it came from, which sending gives to the chat.
_Avoid_: snippet, quote (a quote replies on a passage of the chat)

**Reference**:
An **Attachable** that points at something kept elsewhere (an **Agent artifact** or a part of one, an **Upload part**, a **Project file**, a test case selection, an app's item, a **Codex plugin**'s tag: `plugin-ref`). It lives for one message and is discarded if taken off unsent.

**Project file**:
A file or folder of the **Session**'s folder, attached by its path, never copied.

**Agent artifact**:
A document, file or folder the agent writes for the user to read, edit and comment on.
_Avoid_: Artifact (on its own)

**Artifact comment**:
The user's remark on a passage, line or file of an **Agent artifact**, answered by the agent and resolved by the user.
_Avoid_: comment (on its own), **Element comment** (that is a **Capture**)

**File comment**:
The same remark on a **Project file**, by its path: kept with the **Session**, never in the project, also while the file is not there.
_Avoid_: comment (on its own), code comment

**Finding**:
A check or a bug the agent recorded, for the session's report.

### Routines

**Routine**:
A message Renshi sends by itself at the times the user gave, once or again and again, each time in a new **Session**. It runs on this computer, while Renshi is open.
_Avoid_: automation, scheduled task, cron job

**Run**:
One time a **Routine** came due or was started by hand, up to the end of its **Session**'s first **Turn**. A time that passed without one is a missed run.
_Avoid_: execution, job; **Test run** (a test's verdict)

### Apps

**App setting**:
A choice an app declares and Renshi draws (behind the gear of its **View**, on its page in Settings), kept for the app or for each project.
_Avoid_: preference, option

**View**:
A page of an installed app the user placed in the sidebar, or in the **Sessions** of all or some projects.
_Avoid_: app tab, widget

**Short name**:
What an installed app's tools and skills are called after, made from its name when it is installed and fixed from then on. No two apps have the same one.
_Avoid_: slug (in the UI), alias

**App page**:
One item of an installed app (a ticket, a pull request) open in a tab of a **Session**'s workspace. It lasts until its tab or Renshi closes; added as a view, it is kept.
_Avoid_: view (that one is saved and placed by the user), app tab

**App server**:
An MCP server an app brings to the agents, its tools listed in the app's Tools tab; an app can bring several, each turned off on its own. One is at its vendor, a program on this computer (an npm package of the app), or the app's own **tools**, written in it and run in its own process, which its pages call too.
_Avoid_: connector (in the interface; the code keeps it for a vendor's own server)

**App's skill**:
A skill an installed app brings to every **Chat** with a profile, named after the installation: `testing:set-up`. The user turns it off, or replaces it with a copy of their own.
_Avoid_: plugin skill

**Codex plugin**:
A plugin the user switched on in Codex (a local one or one installed from ChatGPT). Its skills are in the "/" menu as `<plugin>:<skill>`; tagged from "@", Codex uses it for that message, and another agent gets its name only.
_Avoid_: plugin skill (say "a Codex plugin's skill"), app (an app is Renshi's)

**ChatGPT skill**:
A skill of the user's ChatGPT account (ChatGPT → Skills), read with Codex's ChatGPT sign-in and given to every **Chat** with a profile, whatever its agent. Read-only, its text given as it is (no parameters); the user turns it off, or replaces it with a copy of their own.
_Avoid_: OpenAI skill, Codex skill

**Notification archive**:
The notifications of installed apps the user archived: out of Inbox, read, kept by Renshi after their app stops listing them, found again in the Notifications screen's All and Archived tabs. Unrelated to a **Settled** **Session**.
_Avoid_: settled, deleted (Delete removes a notification)

### Interactive results

**Interactive result**:
A page an MCP server ships for a tool's result, shown in the chat in a frame of its own. It can do only what Renshi answers it.
_Avoid_: widget, MCP app (an app is something the user installs), embed

### Browsers

**Session browser**:
A browser of a **Session**, either **Private** or opened on a **Browser identity**.
_Avoid_: tab (say browser tab; a workspace tab is something else)

**Private browser**:
A **Session browser** that forgets everything when it closes.

**Browser identity**:
A named set of sign-ins kept on this computer, shared by every project that uses it.

**Driver**:
The one **Chat** whose agent may act in a **Session browser**; a browser without one is the user's own.

**Site view**:
A page saved on a **Browser identity** as a shortcut of a project ("Add as a view"), listed with the apps' **View**s in the workspace. Each click opens a new **Session browser** on it. The UI says "view".
_Avoid_: bookmark (a bookmark belongs to an identity, in every project), pinned site

### Tests

**Test case**:
One test of the project's Playwright suite.

**Test batch**:
One execution of a selection of **Test cases**; itself an **Attachable**.

**Test run**:
One **Test case**'s verdict inside a **Test batch**.

**Testing**:
The included app that took over the Playwright tabs: its cases and batches in one view of a **Session**, its tools for
the agents, its skills `testing:set-up` and `testing:write-tests`. A batch there runs on one environment, may wait its turn
(two that start the project's web server never run together), and keeps every try of each test with its steps. The
batches run before it stay Renshi's, read-only, and Testing shows them; where it is installed and cannot start, the old
Test Cases and Test Results tabs and test tools **stand in** for it.
