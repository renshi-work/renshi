# Tracing

The user's own traces: each turn of a traced chat sent over OpenTelemetry (OTLP/HTTP, protobuf) to the tracing tool
they set up in Settings → Tracing (Beta: Langfuse, LangSmith, Phoenix or any OpenTelemetry address), with their own
key. A channel of the user's, apart from Renshi's telemetry (`src/main/telemetry/CLAUDE.md`). Off by default; with it
off no turn is traced and nothing leaves.

## Settings

- `Settings.tracing` (`TracingSettings`, `shared/types.ts`): `enabled`, `tool`, `tools` (each tool's address,
  project and Other's header names, kept when another tool is picked), `includeContents`, `scope` (`all` |
  `selected`); `ProjectSettings.traced` is a project's switch under Selected projects (the page's list and the
  project's Tracing tab write the same, both on core's `ProjectScopeControl` rule, `src/shared/core/project-scope.ts`:
  a project's switch off under All goes to Selected with every other project on; Selected the first time, with none
  on, turns every project on). Normalized on load (`normalizeTracing`), changed only by the `tracing.*`
  actions (`main/settings.ts`): an address must be http or https, any host.
- `isTraced(settings, project, configured)` (`shared/traced.ts`) decides a turn when it starts, and the "Traced" mark
  under the message box (`TracedMark`): No project counts only under All projects. A change applies from the next turn.
- Keys and header values live in the keychain (`secretStore('tracing-secrets.json')`, ids `<tool>:<field>`, Other's
  `other:header:<name>`), set through the contract's `setSecret`, never in settings.json. A keychain that refuses one
  (no keyring) shows its reason under the field (`SecretInput`).
- The agent cannot change any of it: both fields are `userOnly` in `src/main/tools/settings-server/access.ts`, on
  `get_settings`' `tracing` page.

## The tools (`shared/tools.ts`, `main/destination.ts`)

- Langfuse: `Authorization: Bearer <secret key>`, `langfuse-project-id`, `x-langfuse-ingestion-version: 4` (else up to
  10 minutes before a trace shows); default `https://cloud.langfuse.com/api/public/otel/v1/traces` (EU). Langfuse's
  OpenTelemetry docs. LangSmith: `x-api-key`, `Langsmith-Project` only when filled in; default
  `https://api.smith.langchain.com/otel/v1/traces` (US). Phoenix: an optional bearer key; default
  `http://localhost:6006/v1/traces`. Other: the address and the named headers. The JSON form of OTLP is not used
  (Phoenix refuses it). "Open ‹tool›" is the address's origin (LangSmith's `api.` dropped).
- Untested here against real accounts: a person sends a test trace to each before a release that changes this.

## Turns as spans (`main/turn-trace.ts`, `main/service.ts`)

- `Chat` feeds `ChatHost.app.tracer` (`TurnTracer`): `deliver` (the words and attachment titles, never the prompt
  sent) and `turnStarted` begin a turn, `write` and `addUsage` feed it, `trackTurn` and `dispose` end it (no turn, no
  trace: an error between turns makes none). No runner changes.
- One trace per turn: `invoke_agent <agent>`, `chat <model>` per answer, `execute_tool <name>` per call (a subagent's
  under its call: Claude, Copilot), the names and `gen_ai.*` attributes of feedback's `chat-trace.ts` (which imports the
  helpers from here), plus OpenInference's `input.value` / `output.value` / `openinference.span.kind`. The chat id is
  `gen_ai.conversation.id`, `session.id` and `langsmith.metadata.thread_id`, so a chat groups its turns. Usage and
  cost on the turn; ERROR status on a failed call or turn; `renshi.stopped`, `renshi.unfinished`.
- Every text is masked before the 8,000-character cut (`redactSecrets`): the session's secret variables, the agents'
  and tracing's keys, URL passwords and secret query parameters. Paths and URLs stay. Contents off: no input, output,
  arguments, results or notice text.
- `createTracing` holds one `TracerProvider` per destination, never registered globally (Sentry has its own; each
  span's parent is passed explicitly). A turn's spans wait in `TurnBuffer` until its root ends, then go to a
  `BatchSpanProcessor` (5 s, 2,048 queued, 10 s a send): turning tracing or the project off drops the turns under way;
  a new tool or address starts a new provider. Quit (`quitFlush` on `will-quit`, after the unsaved files, once, only when something was traced) and an update
  (`UpdaterHost.flush`, `beforeUpdate`: its quit then goes through) end the open turns as interrupted and flush, 2 s at most. Nothing is kept on disk.

## Status and the test

- `TracingState` (`state`, the `changed` event): `configured`, the saved key ids, the last send's result in memory
  (`main/failure.ts` turns a status or a network error into words: 401/403 refused, 404 nothing there, unreachable,
  another answer; never a header) and `testing`. `renderer/status-words.ts` words the status line.
- "Send a test trace" sends a made-up turn ("Renshi test trace", one model call, one tool call) straight through the
  exporter, switch on or off, 10 s at most.

## Seams

- `shared/`: types, `TRACING_TOOLS`, `isTraced`, `tracingContract` (`window.api.tracing`: `state`, `setSecret`,
  `sendTest`, event `changed`).
- `main/`: `createTracing(host)` (`TracingHost`: settings, the keychain store, `heldKeys` the agents' keys, the event),
  `tracingHandlers`, the `tracing.*` patches; wired in `src/main/index.ts`, given to `SessionManager` as its `tracer`.
- `renderer/`: `tracingSettingsPage` and its search rows, `ProjectTracingTab` (the project page's Tracing tab),
  `TracedMark` (in `PlaceLine`), `useTracingState`.
- Tests (Node): the settings rules, `isTraced`, headers per tool, failure words, the exporter against a local
  `node:http` OTLP stand-in (path, protobuf, headers, 401, 404, a closed port), the span builder on a recording sink,
  masking, the service (off drops, a tool change, flush, not global), `Chat`'s calls in order.
