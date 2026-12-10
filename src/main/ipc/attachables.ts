import type { Attachable } from '../../shared/attachables'
import type { AttachablesCalls } from '../../shared/contracts/attachables'
import type { ChatId } from '../../shared/core/ids'
import type { Handlers } from '../../shared/ipc-contract'
import type { Attachables } from '../sessions/attachables'
import { artifactImage } from '../sessions/files'

/** A session's ledger, as the `attachables` handlers use it (`Session.attachables`). */
export type AttachablesLedger = Pick<Attachables, 'attach' | 'hold' | 'delete' | 'require'>

/** Where the `attachables` handlers find the ledger; each resolver throws while the window is closed or the session or chat is gone. */
export interface AttachablesResolvers {
  /** An open session's ledger (`manager.session(id).attachables`). */
  ledgerOf(sessionId: string): AttachablesLedger
  /** The ledger of an open chat's session (`manager.chatSession(id).attachables`). */
  ledgerOfChat(chatId: ChatId): AttachablesLedger
  /** One clipboard for the app: a copy anywhere releases what the last one held, in every session. */
  releaseClipboards(): void
  /** Selects its main file (its video, picture or file, else its folder) in the file manager. */
  reveal(attachable: Attachable): void
}

/** Main's side of `window.api.attachables`. */
export function attachablesHandlers(deps: AttachablesResolvers): Handlers<AttachablesCalls> {
  return {
    attach: async (chatId, artifactId, attached) => void deps.ledgerOfChat(chatId).attach(chatId, artifactId, attached),
    hold: async (chatId, artifactIds) => {
      const ledger = deps.ledgerOfChat(chatId)
      deps.releaseClipboards()
      ledger.hold(artifactIds)
    },
    delete: async (sessionId, artifactId) => void deps.ledgerOf(sessionId).delete(artifactId),
    reveal: async (sessionId, artifactId) => deps.reveal(deps.ledgerOf(sessionId).require(artifactId)),
    image: async (sessionId, artifactId, file) => {
      try {
        return artifactImage(deps.ledgerOf(sessionId).require(artifactId), file)
      } catch {
        return null
      }
    }
  }
}
