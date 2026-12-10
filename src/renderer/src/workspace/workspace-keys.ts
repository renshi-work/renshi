import { useStore } from '@/lib/store'
import { sentAttachables } from '@/lib/artifacts'
import { sessionStore } from '@/store/sessions/store'
import type { SessionData } from '@/store/sessions/reduce'
import { gitRefreshFor, touchedFiles } from '../../../features/changes/renderer'
import { toolKind } from '../../../features/agents/shared'

/**
 * What the workspace derives from every open chat's transcript, each as a string so a streamed item that changes
 * none of them does not render the workspace again: the files the agents touched and the attachments already sent
 * (each joined by newlines), and `gitRefreshFor`'s status and pull request keys.
 */
export interface WorkspaceKeys {
  touched: string
  sent: string
  status: string
  pr: string
}

const NO_KEYS: WorkspaceKeys = { touched: '', sent: '', status: '', pr: '' }

// Read on every store change by four selectors: computed once per change of the transcripts.
const computed = new WeakMap<SessionData['chats'], WorkspaceKeys>()

export function workspaceKeys(open: SessionData): WorkspaceKeys {
  const known = computed.get(open.chats)
  if (known) return known
  const transcripts = Object.values(open.chats).map((c) => c?.items ?? [])
  const items = transcripts.flat()
  const { status, pr } = gitRefreshFor(transcripts, toolKind)
  const keys = { touched: [...touchedFiles(items, open.meta.cwd)].join('\n'), sent: [...sentAttachables(items)].join('\n'), status, pr }
  computed.set(open.chats, keys)
  return keys
}

/** `workspaceKeys` of the session on screen, each key its own subscription. */
export function useWorkspaceKeys(): WorkspaceKeys {
  const keyOf = (key: keyof WorkspaceKeys) => (s: { open: SessionData | null }) => (s.open ? workspaceKeys(s.open)[key] : NO_KEYS[key])
  return {
    touched: useStore(sessionStore, keyOf('touched')),
    sent: useStore(sessionStore, keyOf('sent')),
    status: useStore(sessionStore, keyOf('status')),
    pr: useStore(sessionStore, keyOf('pr'))
  }
}
