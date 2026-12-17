# An agent is told what changed, in the conversation

Status: accepted (2026-12-16).

The briefing used to be sent again whole when something in it changed: in the system prompt of a new process for
Claude Code and Copilot, as a second full copy in a message for Codex and DeepSeek. The first never arrived: Claude Code
records a conversation's system prompt at its first request and a resumed one keeps it until it is compacted. The
Context tab showed what a new agent would get, not what this one had.

Now every agent works the same way: **the start of a conversation is never rewritten; what changed since goes with the
user's next message, as Catch-up notes.** Rewriting the start is silent (the agent repeats the old value it wrote
itself five messages ago) and loses the prompt cache; a note reads in order: it was X, it is Y now.

- **A briefing is a list of sections, each with the facts it states** (`Briefing`, `src/main/sessions/briefing-changes.ts`).
  Two briefings differ where the facts of a section differ. Wording is not a fact: an update of Renshi that rewords a
  section tells a running agent nothing.
- **Each chat keeps what its agent knows** (`StoredChat.knowledge`, saved): the briefing it started with, then each
  section as last told. Before a message goes out, `briefingChanges(known, now)` gives the notes; once it goes, they
  are known. A value changed and changed back before the next message gives nothing. Where the agent may have heard
  another version (a message cut short by Stop, a branch of the conversation), the section is said whole, even unchanged.
- **Short facts are a sentence** (the branch, the environment's URL, a chat's name, variables). Long ones (the project's
  instructions) are the section's new text, which replaces the earlier one.
- **The Context tab and `chat-<slot>.md` are what the agent knows**, and the tab lists what goes with the next message.
  A chat that has not started shows what it will start with.
- **The thread says what the user's settings changed** ("Updated for the agent: environment URL"), not what the
  session does by itself (a branch, a chat opened).
- **A new process is still started for what only a process can take**: variables, connectors, skills, the app repository,
  another connection. That is no longer how the agent hears of it.
- **After a compaction** the notes may be gone with the messages that carried them, so the next message gives them again,
  counted from what the agent still has: the system prompt of its process (Claude Code) or of its conversation's start
  (Copilot). Codex got its briefing in a message, which a compaction may drop: it gets it whole again. DeepSeek does not
  say when it compacts.
- **The profile stays frozen** at the first message: who the agent is does not change in the middle of a conversation.
- **An edit of the environment's URL reaches its running sessions**, unless the session was started on another URL.
