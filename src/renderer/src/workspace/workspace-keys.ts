import { useStore } from '@/lib/store'
import { sentAttachables } from '@/lib/artifacts'
import { sessionStore } from '@/store/sessions/store'
import type { SessionData } from '@/store/sessions/reduce'
import { gitRefreshFor } from '../../../features/changes/renderer'
import { toolKind } from '../../../features/agents/shared'

/**
 * What the workspace derives from every open chat's transcript, each as a string so a streamed item that changes
 * none of them does not render the workspace again: the attachments already sent (joined by newlines), and
 * `gitRefreshFor`'s status and pull request keys.
 */
export interface WorkspaceKeys {
  sent: string
  status: string
  pr: string
}

const NO_KEYS: WorkspaceKeys = { sent: '', status: '', pr: '' }

// Read on every store change by three selectors: computed once per change of the transcripts.
const computed = new WeakMap<SessionData['chats'], WorkspaceKeys>()

export function workspaceKeys(open: SessionData): WorkspaceKeys {
  const known = computed.get(open.chats)
  if (known) return known
  const transcripts = Object.values(open.chats).map((c) => c?.items ?? [])
  const items = transcripts.flat()
  const { status, pr } = gitRefreshFor(transcripts, toolKind)
  const keys = { sent: [...sentAttachables(items)].join('\n'), status, pr }
  computed.set(open.chats, keys)
  return keys
}

/** `workspaceKeys` of the session on screen, each key its own subscription. */
export function useWorkspaceKeys(): WorkspaceKeys {
  const keyOf = (key: keyof WorkspaceKeys) => (s: { open: SessionData | null }) => (s.open ? workspaceKeys(s.open)[key] : NO_KEYS[key])
  return {
    sent: useStore(sessionStore, keyOf('sent')),
    status: useStore(sessionStore, keyOf('status')),
    pr: useStore(sessionStore, keyOf('pr'))
  }
}
