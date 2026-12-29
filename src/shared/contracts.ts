import { agentsContract } from '../features/agents/shared'
import { downloadsContract } from '../features/downloads/shared'
import { updatesContract } from '../features/updates/shared'
import { dictationContract } from '../features/dictation/shared'
import { testsContract } from '../features/tests/shared'
import { uploadsContract } from '../features/uploads/shared'
import { findingsContract } from '../features/findings/shared'
import { feedbackContract } from '../features/feedback/shared'
import { openInContract } from '../features/open-in/shared'
import { linksContract } from '../features/links/shared'
import { notesContract } from '../features/notes/shared'
import { projectFilesContract } from '../features/project-files/shared'
import { changesContract } from '../features/changes/shared'
import { terminalContract } from '../features/terminal/shared'
import { agentArtifactsContract } from '../features/agent-artifacts/shared'
import { capturesContract } from '../features/captures/shared'
import { browserExtensionsContract, browsersContract, chromeImportContract } from '../features/browsers/shared'
import { notificationsContract } from '../features/notifications/shared'
import { routinesContract } from '../features/routines/shared'
import { appsContract } from '../features/apps/shared'
import { vqaImportContract } from '../features/vqa-import/shared'
import { quotesContract } from '../features/quotes/shared'
import { mcpServersContract } from '../features/mcp-servers/shared'
import { tracingContract } from '../features/tracing/shared'
import { interactiveResultsContract } from '../features/interactive-results/shared'
import { codexPluginsContract } from '../features/codex-plugins/shared'
import { chatgptSkillsContract } from '../features/skills/shared'
import { attachablesContract } from './contracts/attachables'
import { chatsContract } from './contracts/chats'
import { projectsContract } from './contracts/projects'
import { sessionsContract } from './contracts/sessions'
import { settingsContract } from './contracts/settings'
import { systemContract } from './contracts/system'
import type { ClientOf } from './ipc-contract'

/**
 * Every IPC contract (decision 14 of docs/architecture/restructure-plan.md), keyed by its name: the preload builds
 * `window.api.<name>` from it, main checks at startup that each one is implemented exactly once, and `Api` derives its
 * contract part from it. A composition file: features never import it.
 */
export const CONTRACTS = {
  system: systemContract,
  projects: projectsContract,
  settings: settingsContract,
  sessions: sessionsContract,
  chats: chatsContract,
  attachables: attachablesContract,
  agents: agentsContract,
  downloads: downloadsContract,
  updates: updatesContract,
  dictation: dictationContract,
  uploads: uploadsContract,
  tests: testsContract,
  findings: findingsContract,
  feedback: feedbackContract,
  openIn: openInContract,
  links: linksContract,
  notes: notesContract,
  projectFiles: projectFilesContract,
  changes: changesContract,
  terminal: terminalContract,
  agentArtifacts: agentArtifactsContract,
  captures: capturesContract,
  browsers: browsersContract,
  browserExtensions: browserExtensionsContract,
  chromeImport: chromeImportContract,
  notifications: notificationsContract,
  routines: routinesContract,
  apps: appsContract,
  quotes: quotesContract,
  mcpServers: mcpServersContract,
  interactiveResults: interactiveResultsContract,
  vqaImport: vqaImportContract,
  tracing: tracingContract,
  codexPlugins: codexPluginsContract,
  chatgptSkills: chatgptSkillsContract
} as const

/** `window.api`'s contract part: `window.api.downloads.cancel(…)`, `window.api.downloads.on(…)`. */
export type ContractsApi = { [K in keyof typeof CONTRACTS]: ClientOf<(typeof CONTRACTS)[K]> }
