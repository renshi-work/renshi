# Telemetry

Sentry crash reports and PostHog usage events (`index.ts`). What events may carry: the root `CLAUDE.md`.

- Always on, no switch (decided 2026-11-24): they run in packaged builds, or in `pnpm dev` with
  `MAIN_VITE_TELEMETRY=1`, and need build-time keys (declared in `src/main/env.d.ts`). Use each vendor's EU region.
- On screen: `telemetryScope()` (`scope.ts`, `system.telemetry`) reads the senders' own checks; the onboarding name step and
  Settings → General word it with `telemetryNotice` (`src/shared/core/telemetry.ts`). A new sender joins it.
- Sentry (`@sentry/electron`): main init before ready, renderer init in `main.tsx`, the preload import bundled in
  (`electron.vite.config.ts`). PostHog (`posthog-node`) from main only: `track()`.
- What the SDK adds by itself is cut in `scrub.ts` (`beforeBreadcrumb` and an event processor, so the feedback and
  the renderers' events too): breadcrumbs only Electron's app/window events and child processes, without their data
  (a browser's page URL, a program's path); no timezone or boot time. `dataCollection` infers no IP and keeps no URL
  query or local variables (and the Sentry project has "Prevent Storing of IP Addresses" on, since 2026-12-12).
  Checked by sending to a local stand-in for Sentry and reading the envelope.
- Crash reports lose more (`scrubCrash`, `beforeSend`, never a feedback): web addresses become `<url>`, absolute paths
  `<project>/…`, `~/…` or `<path>` (Renshi's own files stay), in every text of the event, a crashed page's address
  included. A native crash's memory dump is never sent: it holds the process's whole environment, API keys included.
- Identity: a random install id (`userData/install-id`, `userId()`) plus `Settings.userName`, given to Sentry's user
  and PostHog's `identify` and updated on change.
- Renshi sends the Renshi team no conversations, but for a chat the user adds to Send feedback.
- The user's own traces (Settings → Tracing, `src/features/tracing/CLAUDE.md`) are not telemetry: their channel, to
  their tool, on their own OpenTelemetry provider, never Sentry's; nothing here reads or words them.

## The app log and Send feedback

- `app-log.ts`: a ring of main's last ~300 lines and ~50 errors, in memory, never attached to crash reports. Fed by
  `installAppLog` (main's console.warn / console.error, uncaught exceptions and unhandled rejections observed, gone
  window or child processes), `reportError` (with its Sentry event id), a chat's runner errors (`chat.ts`) and the
  window's errors (`system.logError`: `main.tsx`'s listeners and `onCaughtError`). `redactPaths` runs on every line:
  home `~`, the projects `<project>`, the app `<app>`, the data folder `<data>` (roots: `setLogRoots`, from index.ts);
  `redactUrls` cuts web addresses to scheme and host. Prompt text an error quotes stays: the user sees it before sending.
- Send feedback (`src/features/feedback/CLAUDE.md`) is a separate channel: the user writes it, sees every item (the
  screenshots, a recording of the window, the log and errors, a chat's turns only when added; the system, agents and
  name always, listed in Preview) and sends it; `sendFeedback` is Sentry's `captureFeedback`, with
  `Settings.feedbackEmail` as its email only, never Sentry's user. It waits for Sentry's answer 5 s plus 1 s a MB
  attached (a minute at most) before calling the report queued.
- Tracing is on for that alone: `tracesSampler` keeps only a root span marked `renshi.feedback`, so every span the SDK
  starts by itself is dropped. `sendFeedback` with a conversation (`FeedbackSend.trace`, features/feedback's type) starts a new trace, its
  spans at their own past times, and captures the feedback inside it. Spans skip event processors (`scrub.ts`).

## Events

- Every event carries `app_version`, `build` (`release` when packaged, `dev` in `pnpm dev`; Sentry's `environment` too)
  and the OS. One about a chat carries `chatTelemetry`: `cli` (the `ProviderId`; older versions: `agent`) and the random
  `session_id` and `chat_id` (`routine_run`: `session_id`). On `message_sent`, `agent_turn_ended`, `session_created` and
  `skill_used`, `by` (`CausedBy`) says who caused it: `user`, `routine` (a routine's run, whoever started it:
  `routine_run.by`), or on a turn `agent` (it began one by itself). Elsewhere `by` is who acted (`user` / `agent`), or
  for `routine_run` what started the run (`schedule` / `user` / `agent`).
- The list, every event with its properties: `TelemetryEvents` (`src/shared/core/telemetry-events.ts`). `track` and
  every host's (`Track`) take only these, so an unknown event, a missing property or a value outside its list fails
  `pnpm typecheck` (`telemetry-events.test.ts`). A new event or property goes there first. Main tracks them where they
  happen (`index.ts`, `chat.ts`, `sessions/`, the `chats` and `sessions` handlers in `ipc/`, the features). `agent_turn_ended` carries `by` (whose message started it), `cli_version`, model, effort, permissions, profile, connection, outcome, a failed
  one's `error_cause` (a `TurnErrorCause` or `unknown`, never the error's words), duration, tool calls, tokens and cost (each runner's `TurnUsage`: the agents feature).
- `message_sent` is counted by `Chat` once the message is in the transcript (a queued one when it goes out; never a
  retry, `message_retried`): `by`, `sent_via` (`SENT_VIA`, what the person pressed, named by the renderer and checked by
  `userSent`; `none` for a routine), `starts_session`, `starts_chat` (a branch's copied turns are not its own), `queued`,
  `sent_early` ("Stop and send"), `attachment_count`. Each send passes a `MessageOrigin`. Older versions: none of these.
- Values that would name the user's things are folded to a kind: `skillTelemetry` (a built-in skill's name, else
  `custom` / `app` / `chatgpt` / `other`), `toolTelemetry` (browser / file / shell / settings…).
- A chat's profile (`profileTelemetry`): `profile_created_by` (`renshi`: a starter, edited or not; `user`) and
  `profile_id`, which `track` sends as `hiddenId` (`hidden-id.ts`): a hash under `userData/telemetry-key`, random and
  never sent, so one profile has one value per install and nobody can tell which it is; `none` for no profile.
- The interface sends only `UiEvent`s through `trackUi` (`system.track`); main drops anything `UI_EVENTS`
  (`src/shared/telemetry.ts`) does not allow, at run time. A new event from the interface needs its `UiEvent` member
  and its allowed values there; `TelemetryEvents` takes it from `UiEvent`.
