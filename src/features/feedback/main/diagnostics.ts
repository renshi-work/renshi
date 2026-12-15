import type { FeedbackDiagnostics, RecentError } from '../shared'

/** What the diagnostics are read from (Electron's `app`, the agents' statuses, main's app log). */
export interface DiagnosticsHost {
  appVersion: string
  /** "macOS 15.2" and the like. */
  os(): string
  arch: string
  locale(): string
  /** Every agent's status: only installed ones are kept, by name and version (never `facts` or `path`). */
  agents(): Promise<Array<{ name: string; installed: boolean; version?: string }>>
  errors(): RecentError[]
  log(): string[]
}

/** The version number in a CLI's own words ("codex-cli 0.177.1", "2.1.3 (Claude Code)"), else the words as they are. */
export function versionNumber(raw: string): string {
  return raw.match(/\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.]+)?/)?.[0] ?? raw.trim()
}

export async function readDiagnostics(host: DiagnosticsHost): Promise<FeedbackDiagnostics> {
  const agents = await host.agents().catch(() => [])
  return {
    system: { app: host.appVersion, os: host.os(), arch: host.arch, locale: host.locale() },
    agents: agents.filter((a) => a.installed).map((a) => ({ name: a.name, ...(a.version ? { version: versionNumber(a.version) } : {}) })),
    errors: host.errors(),
    log: host.log()
  }
}
