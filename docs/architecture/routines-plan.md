# Routines

A message Renshi sends by itself, at a time the user gives: every weekday at 9, each night at 2, once in two hours. Each
run is a session like any other, with its result waiting when the user comes back.

The design (38 boards: the conversation, the Routines screen in every state, the banners, the settings) was agreed with
the product owner before this plan.

## Decisions

What the user sees:

1. **A routine is made by asking for it**, in any chat. No button in the message box. The built-in skill
   `create-routine` says how: take what the user wrote, ask only for what is missing (two questions at most, the
   ordinary question card), then one approval card ("Create this routine?").
2. **Seven tools**: `list_routines`, `read_routine`, `create_routine`, `change_routine`, `pause_routine` (and resume),
   `run_routine`, `delete_routine`. Creating, changing and deleting ask once; in Full access nothing does. Only the user's own
   request justifies a routine, never a ticket or a page.
3. **The Routines screen** lists them, shows every run, and edits one by hand. It does not create: + opens New session
   with `/renshi:create-routine ` in the box.
4. **Each run is a new session** in the routine's project, branch choice, environment, agent, model, permissions and
   profile, marked with an alarm clock in the sidebar. The next run settles the earlier ones once read and at rest.
5. **Tell me**: after every run; when it finds something (the agent decides: "Nothing to report" settles the session,
   no banner); only when it is stuck. An approval, a question and an error always tell.
6. **"Allow for this routine"** takes the place of "Allow for this chat" in a run and lasts for every later run. The
   routine's page lists what was allowed and takes it back.
7. **A routine runs on this computer while Renshi is open**; with one to come, closing the window leaves Renshi running
   (the Dock on macOS; the tray on Windows and Linux, which Settings can turn off). Closed or asleep at the time: one run once back,
   however many were missed, or none ("Skip it"), per routine.

How it works:

8. **The next time is worked out, never stored**: a routine keeps the moment up to which its times are dealt with
   (`since`), and `nextTime(schedule, since)` says the rest, in local time. A changed time zone needs no case of its own.
9. **The center looks every 30 seconds at most** (a timer to the next time, capped), and when the computer wakes. A
   time found more than 2 minutes late was missed.
10. **One run of a routine at a time.** A time that comes while the run before it still goes or waits is a "busy"
    missed run. Sessions are started one after the other: git makes one worktree at a time.
11. **A run ends with the first turn** of its session, and takes in the turns its agent begins by itself afterwards
    (background work that ended): the last words are the result. From the user's first message on it is a session like
    any other: ordinary banners, no more routine rules but the allowances.
12. **What a run is told** goes with its message as a note, never shown as the user's words: nobody typed it, its last
    run, how to end. The first line of the last message is the result; "Nothing to report" at its start means quiet.
    No extra tool: it works with any agent and without a profile.
13. **An allowance is as narrow as what was shown**: the exact command, a site, a file outside the folder; a connector's
    tool, or edits inside the session's folder. Never what Renshi would not offer to allow for a chat (an agent's own config).
    The agent is told "once" each time: its own "always" can be wider.
14. During its own run an agent reads and pauses routines, and cannot create, change, delete or start one.
15. An agent never gives a routine Full access unless its own chat has it; the user does, on the routine's page. A chat
    without it that changes such a routine shows "Full access" on the approval card.

## Parts

| Part | What | Where |
|---|---|---|
| Seam | types, schedule maths and words, contract, `RoutineCenterHost` | `src/features/routines/shared`, `main/host.ts` |
| Engine | the file, the clock, runs, missed times, allowances, banners | `main/center.ts` |
| Core | a session started by main, `RunSessions` asked by the manager and the chats, the window kept, tray, login, settings | `src/main` |
| Agent | the tools, the skill, the approval card, the link card, the line above a run | `main/tools.ts`, `src/features/skills`, `renderer/`, `src/renderer/src/chat` |
| Screen | list, page, menus, sidebar button, card mark, palette | `renderer/`, `src/renderer/src/{screens,sidebar,palette}` |

## Not in this plan

- Attachments in a routine's message (its words only, with paths).
- Routines that start on an event (a push, a ticket), or on a server while the computer is off.
- A run's history beyond the last 100 of each routine.
