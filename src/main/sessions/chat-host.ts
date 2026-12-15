import type { ChatMeta } from '../../shared/core/sessions'
import { folderPeers, openChats } from '../../shared/chats'
import { AGENT_NAMES } from '../../features/agents/shared'
import { agentVersion, connectionFingerprint, createRunner, newerThanTestedNote } from '../../features/agents/main'
import { chatApps, chatConnectors } from '../../features/apps/main'
import { checkedOut } from '../platform/git'
import type { ChatHost } from '../chats/host'
import { playwrightOutputDir } from './briefing'
import type { SessionManager } from './manager'
import type { Session } from './session'
import { saveChat } from './store'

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
      saveChat: (data) => saveChat(session.meta.id, chat.id, data),
      // The provider the chat runs on now (the meta is the chat's own, changed in place).
      adoptTitle: (words) => session.adoptTitle(words, chat.provider),
      beforeFirstSend: () => session.beforeFirstSend(),
      beforeSend: (attachables) => session.beforeSend(chat.id, attachables),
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
      activityChanged: () => manager.updateKeepAwake()
    },
    agent: {
      createRunner,
      connection: connectionFingerprint,
      errorNote: (provider, error, cause) => newerThanTestedNote(provider, agentVersion(provider), error, cause),
      version: agentVersion,
      mcpUrls: () => manager.tools.urlsFor(session.meta.id, chat.id),
      closeTools: () => manager.tools.closeChat(chat.id),
      connectors: (provider, profile, env) => chatConnectors(provider, profile, manager.tools.urlsFor(session.meta.id, chat.id).apps, session.meta.id, env),
      apps: chatApps,
      browsers: () => session.browsers,
      browserServer: (target, secrets) => manager.playwright.createServer(target, session.meta.cwd, playwrightOutputDir(session.meta), secrets)
    },
    emit: manager.events.chats,
    mcpServersChanged: () => manager.events.mcpServers.changed({ chatId: chat.id })
  }
}
