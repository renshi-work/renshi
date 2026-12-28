# A session is created at its first message

Status: accepted (2026-12-15), amended 2026-12-28 (views before the first message, below).

"New session" opens a page where the user writes, attaches files and picks the project, the branch and the environment.
The session, its branch, its copy of the repository and its setup script only come when the first message is sent. Until
then it is a **draft session** (`src/main/sessions/drafts.ts`).

This reverses the earlier rule, a **blank session** created at the click so that every workspace tab worked before the
first message. Its price was paid on each click: a wait for the copy (and for the remote, up to 20 seconds), in a project
the user had not chosen, and a branch and a folder left behind when they changed their mind. The workspace (browsers,
terminal, files, notes) now comes with the first message.

- **The draft lives in main, as a real `Session`.** The composer needs attachments, models, "/" commands, @ files,
  profiles and permissions, all of which main gives by session and chat id. A renderer-only draft would need a second
  path for each. A draft answers the same calls, with the folder it will start from, and keeps its ids once created,
  so the page becomes the chat without a remount.
- **It stays out of `SessionManager`'s list**, so nothing that walks the sessions (the sidebar, the store, the launch
  clean-up, the agent's view of the others) has to know about drafts.
- **Creation is all or nothing.** Attachments are staged in the app's data folder and move in at Send. A failure, or the
  app stopping in between, removes the branch and the folder and gives the message back.
- **What writes in the session's folder before any message still creates at once**: "Edit with the agent" (a blank
  session) and a project's setup session.

## Amended 2026-12-28: views before the first message

The page now opens the project's views before the first message: an app's view placed in its sessions, a site view,
New browser, and Files, read-only, while the session would work in the project folder. The other tabs (Changes,
Terminal, Run, Artifacts, Captures, Downloads, Uploads, Notes, Context, the tests', an app that needs its session, and
Files while a separate copy is chosen) show disabled, with one line saying they come with the first message.

Why: a user who wanted to look at their tickets, their mail or a site before saying anything had to write first, since
the views lived only in a session's workspace. Opening them asks for nothing on disk, so the price this decision
avoided is not paid again: no branch, copy or setup script before Send.

- **The draft owns its browsers.** A site view or New browser opens a session browser of the draft; it keeps its id when
  the message makes the session, so nothing reloads. A draft dropped closes them as a deleted session's do. The agent
  gets no browser it was not given.
- **Files reads the project folder and writes nothing**, the renderer and main both refusing, since the folder the
  session works in is only decided at Send.
- **The same workspace is mounted on the page and in the session**, so Send remounts nothing: the open views and
  browsers stay, the greyed rows become normal and Files writable.
- Plan and the questions answered: `docs/architecture/views-before-first-message-plan.md`.
