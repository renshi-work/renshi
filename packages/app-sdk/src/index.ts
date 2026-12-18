/**
 * @renshi/app-sdk: the contract installed apps build against (docs/adr/0004). Source-only; it never imports Renshi itself:
 * Renshi implements these interfaces (decision 19 of docs/architecture/restructure-plan.md).
 */
export { DEFAULT_SDK_RANGE, HOST_MODULES, hostModuleId, SDK_VERSION, type HostModuleId } from './version'
export { rangeMajor, sdkRangeAccepts } from './range'
export { majorOf, surfaceProblems, type ApiFile } from './surface'
export type * from './types'
export type * from './modules'
export type { AgentAnswer, AppMcp, AppMcpServers, ToolCalls, ToolDef } from './session'
