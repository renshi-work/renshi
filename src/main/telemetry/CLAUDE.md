# Telemetry

Sentry crash reports and PostHog usage events (`index.ts`). What events may carry: the root `CLAUDE.md`.

- Always on, no switch (decided 2026-11-24): they run in packaged builds, or in `pnpm dev` with
  `MAIN_VITE_TELEMETRY=1`, and need build-time keys (declared in `src/main/env.d.ts`). Use each vendor's EU region.
- On screen: `telemetryScope()` (`scope.ts`, `system.telemetry`) reads the senders' own checks; the onboarding name step and
  Settings → General word it with `telemetryNotice` (`src/shared/core/telemetry.ts`). A new sender joins it.
- Sentry (`@sentry/electron`): main init before ready, renderer init in `main.tsx`, the preload import bundled in
  (`electron.vite.config.ts`). PostHog (`posthog-node`) from main only: `track()`.
- Identity: a random install id (`userData/install-id`, `userId()`) plus `Settings.userName`, given to Sentry's user
  and PostHog's `identify` and updated on change.
- Renshi sends the Renshi team no conversations. The LangSmith traces of the agent's work were removed on 2026-12-10:
  a key built into the app is readable by anyone, and strangers' conversations need an opt-in first. Bringing them
  back: Linear DUC-1495 (the removed code, telemetry/tracing.ts and redact.ts, is in git history).

## Events

- Every event carries `app_version`, `build` (`release` when packaged, `dev` in `pnpm dev`; Sentry's `environment` too)
  and the OS.
- Main tracks them where they happen (`index.ts`, `chat.ts`, `sessions/session.ts`, the features): grep `track(` for
  the list. `agent_turn_ended` carries agent, model, effort, permissions, profile, connection, outcome, duration, tool
  calls, tokens and cost (each runner's `TurnUsage`: the agents feature).
- `message_sent` is counted once the chat accepts the message, with its `source` (`MessageSource`: composer,
  first_message, app_start, branch_action, app_share; `messageSentProperties`), by the `chats.send` handler and by
  `sendFirstMessage`; a queued message counts once, when queued. Events with none (older versions): "unknown".
- Values that would name the user's things are folded to a kind: `skillTelemetry` (a built-in skill's name, else
  `custom` / `other`), `toolTelemetry` (browser / file / shell / settings…), `profileTelemetry`.
- The interface sends only `UiEvent`s through `trackUi` (`system.track`); main drops anything `UI_EVENTS`
  (`src/shared/telemetry.ts`) does not allow. A new event from the interface needs its `UiEvent` member and its allowed
  values there.
