# Routines run on this computer, while Renshi is open

Status: accepted (2026-12-16).

A routine is a message Renshi sends by itself at its times. Its run needs what a session needs: the project's folder,
the agent the user installed and signed in to, their browsers, their connections. All of it is on their computer, so the
routines run there too, with no server and no background service of their own.

- **Each run is a session like any other**, made by the same code as the user's. It is read, answered, continued and
  deleted the same way, and needs no screen of its own.
- **With a run to come, closing the window only hides it.** The sessions and their agents live with the window; a
  second process for the routines would have meant two owners of the sessions' files. macOS always does it (an app
  stays open without a window there), Windows and Linux with an icon in the tray and a setting to turn it off.
- **The next time is worked out, never stored.** A routine keeps the moment up to which its times are dealt with
  (`since`); its schedule gives the rest, in local time. A clock set back, another time zone, an edited schedule or a
  computer asleep for a week are then the same case: look at what came since.
- **A missed time runs once, or not at all**, as the routine says, however many times went by: ten catch-up runs of
  "summarize the new tickets" would say the same thing ten times.
- **What the agent may do with nobody there is decided beforehand**: the routine's permission, and what the user
  allowed for it, as narrow as the request they saw. Anything else waits for them. An agent cannot give a routine more
  than its own chat has.
- **A run says its result in the first line of its last message.** No tool to report with: it works with every agent,
  and without a profile.

Not chosen: the system's own scheduler (launchd, Task Scheduler, systemd), three integrations that would still have to
open Renshi to run anything; a server, which has neither the folder nor the agent's sign-in. Either can be added later
for a computer that is off, without changing what a routine is.
