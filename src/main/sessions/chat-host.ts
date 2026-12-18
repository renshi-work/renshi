import type { ChatMeta } from '../../shared/core/sessions'
import type { MessagePart } from '../../shared/core/transcript'
import { chatStarted, folderPeers, openChats } from '../../shared/chats'
import { AGENT_NAMES } from '../../features/agents/shared'
import { agentVersion, connectionFingerprint, createRunner, newerThanTestedNote } from '../../features/agents/main'
import { chatApps, chatConnectors } from '../../features/apps/main'
import { checkedOut } from '../platform/git'
import type { ChatHost } from '../chats/host'
import { playwrightOutputDir } from './briefing'
import type { SessionManager } from './manager'
import type { Session } from './session'

/** The real `ChatHost` of one chat of `session` (`chat`: its meta), built by the session when it opens the chat. */
export function chatHost(session: Session, manager: SessionManager, chat: ChatMeta): ChatHost {
  return {
    session: {
      get meta() {
        return session.meta
      },
      save: () => session.save(),
      touch: () => session.touch(),
      metaChanged: () => manager.events.sessions.meta({ meta: session.meta }),
      saveChat: (data) => session.saveChat(chat.id, data),
      keepToolImages: (images) => session.toolImages.keep(images),
      results: () => session.toolResults,
      // The provider the chat runs on now (the meta is the chat's own, changed in place).
      adoptTitle: (words) => session.adoptTitle(words, chat.provider),
      get place() {
        return session.meta.draft ? (words: string, parts: MessagePart[]) => manager.drafts.place(session, words, parts) : undefined
      },
      beforeFirstSend: () => session.beforeFirstSend(),
      // A closed chat counts only when something was said in it: one closed with a draft only is kept, empty.
      othersStarted: () => session.meta.chats.some((c) => c.id !== chat.id && chatStarted(c, session.data.chats[c.id])),
      beforeSend: (attachables) => session.beforeSend(chat.id, attachables),
      sliceNotes: () => session.sliceNotes(chat.id),
      turnEnded: () => session.turnEnded(chat.id),
      activity: (what) => session.activity(what),
      briefingsChanged: (scope) => session.briefingsChanged(scope === 'others' ? chat.id : undefined),
      folder: () =>
        session.meta.worktree
          ? { branch: checkedOut(session.meta.cwd), peers: [] }
          : {
              branch: checkedOut(session.meta.cwd),
              peers: folderPeers(session.meta, manager.list()).map((s) => ({
                title: s.title,
                agent: [...new Set(openChats(s).filter((c) => c.status === 'running' || c.waiting).map((c) => AGENT_NAMES[c.provider]))].join(' and ')
              }))
            },
      writes: () => manager.folderWrites.of(session.meta.cwd)
    },
    ledger: session.attachables,
    app: {
      notify: (kind, text) => manager.notify(session, chat, kind, text),
      onScreen: () => manager.chatOnScreen(session, chat.id),
      activityChanged: () => manager.agentActivity(session),
      tracer: manager.tracer,
      wentOn: (text) => {
        if (session.meta.routine && session.meta.chats[0]?.id === chat.id) manager.routines.notify(session.meta.id, 'finish', text)
      },
      allowance: (toolName, input) => (session.meta.routine ? manager.routines.allowance(session.meta.id, toolName, input) : undefined),
      allow: (toolName, input) => {
        if (session.meta.routine) manager.routines.allow(session.meta.id, toolName, input)
      }
    },
    agent: {
      createRunner,
      connection: connectionFingerprint,
      errorNote: (provider, error, cause) => newerThanTestedNote(provider, agentVersion(provider), error, cause),
      version: agentVersion,
      mcpUrls: () => manager.tools.urlsFor(session.meta.id, chat.id),
      closeTools: () => manager.tools.closeChat(chat.id),
      connectors: (provider, profile, env) => chatConnectors(provider, profile, manager.tools.urlsFor(session.meta.id, chat.id).apps, session.meta, env),
      apps: (provider, profile, env) => chatApps(provider, profile, session.meta.project, env),
      browsers: () => session.browsers,
      extensions: () => manager.browsers.extensions,
      browserServer: (target, secrets) => manager.playwright.createServer(target, session.meta.cwd, playwrightOutputDir(session.meta), secrets)
    },
    emit: manager.events.chats,
    mcpServersChanged: () => manager.events.mcpServers.changed({ chatId: chat.id })
  }
}
