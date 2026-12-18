# Tracing

The user's own traces: each turn of a traced chat sent over OpenTelemetry (OTLP/HTTP, protobuf) to the tracing tool
they set up in Settings → Tracing (Langfuse, LangSmith, Phoenix or any OpenTelemetry address), with their own key. A
channel of the user's, apart from Renshi's telemetry (`src/main/telemetry/CLAUDE.md`). Off by default.

## Settings

- `Settings.tracing` (`TracingSettings`, `shared/types.ts`): `enabled`, `tool`, `tools` (each tool's address,
  project and Other's header names, kept when another tool is picked), `includeContents`, `scope` (`all` |
  `selected`); `ProjectSettings.traced` is a project's switch under Selected projects. Normalized on load
  (`normalizeTracing`), changed only by the `tracing.*` actions (`main/settings.ts`): an address must be http(s).
- `isTraced(settings, project, configured)` (`shared/traced.ts`) decides a turn when it starts, and the "Traced" mark:
  No project counts only under All projects.
- The agent cannot change any of it: both fields are `userOnly` in `src/main/tools/settings-server/access.ts`, on
  `get_settings`' `tracing` page.
