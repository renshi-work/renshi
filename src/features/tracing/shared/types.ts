/** The tracing tools Settings → Tracing offers, in its menu's order: three by name, then any OpenTelemetry one. */
export type TracingToolId = 'langfuse' | 'langsmith' | 'phoenix' | 'other'

/** Where one tool's traces go, as saved in settings.json: never a key (those are in the keychain). */
export interface TracingDestination {
  /** The tool's OTLP/HTTP traces address. Empty or missing: the tool's default (`TRACING_TOOLS`). */
  url?: string
  /** Langfuse's project id, LangSmith's project (optional). */
  project?: string
  /** "Other": the names of the headers sent, in order; each value is in the keychain. */
  headers?: string[]
}

/** Settings → Tracing (`Settings.tracing`). Off by default: nothing leaves until the user turns it on. */
export interface TracingSettings {
  /** Send traces. */
  enabled: boolean
  /** The one tool traces go to. */
  tool: TracingToolId
  /** Each tool's own address and fields, kept when another one is picked. */
  tools: Partial<Record<TracingToolId, TracingDestination>>
  /** Messages, answers and tool inputs and outputs in the spans; off: names, timings, models and tokens only. */
  includeContents: boolean
  /** Every project and No project, or only the projects switched on (`ProjectSettings.traced`). */
  scope: 'all' | 'selected'
}

/** The part of Settings tracing reads and changes. */
export interface TracingSettingsPart {
  tracing: TracingSettings
  projects: Record<string, { traced?: boolean }>
}

/** The `tracing.*` members of core's `SettingsAction`, applied by `applySettingsAction` (features/tracing/main/settings.ts). */
export type TracingSettingsAction =
  | { type: 'tracing.set'; patch: Partial<Pick<TracingSettings, 'enabled' | 'tool' | 'includeContents' | 'scope'>> }
  /** One tool's address, project or header names (the fields given; '' clears one). */
  | { type: 'tracing.destination'; tool: TracingToolId; destination: TracingDestination }
  /** A project's switch (`ProjectSettings.traced`): the same on Settings → Tracing and in the project's Tracing tab. */
  | { type: 'tracing.project'; project: string; traced: boolean }

/** Why the last send failed, in the words the status line uses (`failure.ts` in main). */
export interface TracingFailure {
  kind: 'refused' | 'not-found' | 'unreachable' | 'answered'
  /** The HTTP status, when the tool answered. */
  status?: number
  /** The tool's status text, or the network error's. */
  statusText?: string
  /** host[:port][/path] of the address, never a header. */
  where: string
}

/** The result of the last send (a turn's batch or the test), in memory only. */
export interface TracingResult {
  ok: boolean
  /** Milliseconds since the epoch. */
  at: number
  /** The test's round trip, in milliseconds. */
  ms?: number
  /** Whether this result is the test's. */
  test?: boolean
  failure?: TracingFailure
}

/** What Settings → Tracing, the project's tab and the "Traced" mark read of main. */
export interface TracingState {
  /** The tool picked has everything it needs: a web address and its required fields and key. */
  configured: boolean
  /** The keychain ids saved (`<tool>:<field>`), never a value. */
  secrets: string[]
  /** The last send to the tool picked; none since launch or since the tool changed. */
  status?: TracingResult
  /** A test trace is on its way. */
  testing: boolean
}
