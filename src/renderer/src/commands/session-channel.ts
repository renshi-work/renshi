import { isBrowserCommand, isBrowserRequest, type ChatPaneRequest, type SessionRequest, type WorkspaceRequest } from '@/lib/workspace'
import { draftDisabled, type DraftOpening, type DraftWorkspace } from '@/workspace/pills'

/** The part of a session's screen a request is for: the workspace (WorkspacePanel) or the chat pane (SessionView). */
export type RequestTarget = 'workspace' | 'chat-pane'

type RequestFor<T extends RequestTarget> = T extends 'workspace' ? WorkspaceRequest : ChatPaneRequest

/** Which part of the screen runs a request. */
export function requestTarget(request: SessionRequest): RequestTarget {
  return request.kind === 'compose' || request.kind === 'chat' || request.kind === 'show-chat' || request.kind === 'focus-chat' ? 'chat-pane' : 'workspace'
}

/**
 * What a request asks to open on the new session page (`draftDisabled` decides); null: what only a session does once
 * its first message made it (Commit, an artifact, the chat's commands, the list layout).
 */
function draftOpening(request: SessionRequest): DraftOpening | null {
  switch (request.kind) {
    // Its `needsSession` is the workspace's to know: WorkspacePanel's `open` asks again.
    case 'open-view':
      return { kind: 'view' }
    case 'show-tab':
      return { kind: 'tab', tab: request.tab }
    case 'open-terminal':
      return { kind: 'terminal' }
    case 'command': {
      const { command } = request
      if (isBrowserCommand(command)) return { kind: 'browser' }
      if (command.type === 'show-workspace-tab') return { kind: 'tab', tab: command.tab }
      return command.type === 'toggle-terminal' || command.type === 'run' ? { kind: 'terminal' } : null
    }
    default:
      return isBrowserRequest(request) ? { kind: 'browser' } : null
  }
}

/**
 * What the new session page (a draft, docs/adr/0009) takes: what opens there (`draftDisabled`), every browser command
 * and request as in a session (a new tab, find, a capture tool…). Its other requests come with the first message.
 */
export const draftTakes = (request: SessionRequest, draft: DraftWorkspace): boolean => {
  const opening = draftOpening(request)
  return !!opening && !draftDisabled(opening, draft)
}

export interface SessionChannel {
  /** Asks session `sessionId`'s screen to do something: at once when that part is mounted, else once it subscribes. */
  post(sessionId: string, request: SessionRequest): void
  /** Takes the requests for one part of a session's screen, first those held for it; returns the unsubscribe. */
  subscribe<T extends RequestTarget>(sessionId: string, target: T, handler: (request: RequestFor<T>) => void): () => void
  /** The user left the session: what was held for its screen is dropped. */
  leave(sessionId: string): void
}

/**
 * Session requests, addressed by session id (ADR 0005): delivered synchronously to a mounted subscriber; otherwise held
 * per session and target and delivered once, in order, when that target subscribes; dropped when the session is left.
 */
export function createSessionChannel(): SessionChannel {
  const key = (sessionId: string, target: RequestTarget) => `${target}\n${sessionId}`
  const handlers = new Map<string, Set<(request: SessionRequest) => void>>()
  const held = new Map<string, SessionRequest[]>()
  return {
    post(sessionId, request) {
      const at = key(sessionId, requestTarget(request))
      const subscribed = handlers.get(at)
      if (subscribed?.size) for (const handler of [...subscribed]) handler(request)
      else held.set(at, [...(held.get(at) ?? []), request])
    },
    subscribe(sessionId, target, handler) {
      const at = key(sessionId, target)
      const run = handler as (request: SessionRequest) => void
      const set = handlers.get(at) ?? new Set()
      handlers.set(at, set)
      set.add(run)
      const waiting = held.get(at)
      held.delete(at)
      for (const request of waiting ?? []) run(request)
      return () => {
        set.delete(run)
        if (!set.size && handlers.get(at) === set) handlers.delete(at)
      }
    },
    leave(sessionId) {
      for (const target of ['workspace', 'chat-pane'] as const) held.delete(key(sessionId, target))
    }
  }
}

/** The window's channel: App posts (commands/dispatch.ts' `post`), SessionView and WorkspacePanel subscribe. */
export const sessionChannel = createSessionChannel()
