# A session is created at its first message

Status: accepted (2026-12-15).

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
