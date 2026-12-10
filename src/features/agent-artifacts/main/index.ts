/** The Agent artifacts feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { SessionAgentArtifacts, type AgentArtifactsHost, type ArtifactRefLedger } from './session-artifacts'
export { AgentArtifactStore, type AgentArtifactData } from './store'
export { agentArtifactsHandlers, type AgentArtifactsHandlersDeps } from './handlers'
export { registerAgentArtifactTools, registerCreateArtifactTool, type AgentArtifactToolsContext } from './tools'
export { artifactRefKind } from './kind'
export { agentArtifactsSection, artifactRefPrompt } from './agent-text'
