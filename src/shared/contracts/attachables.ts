import type { Attachable } from '../attachables'
import type { ChatId } from '../core/ids'
import { defineContract } from '../ipc-contract'

/**
 * A session's Attachables (captures, uploads, downloads, test batches…, whatever their kind): attached to a chat's next
 * message or taken off, held by a copy in the composer, deleted, shown in the file manager: `window.api.attachables`.
 * Wire names keep the old word (`artifacts`, `artifactId`): decision 3 of the restructure plan.
 */
export interface AttachablesCalls {
  /** Adds an Attachable to the chat's next message, or takes it off. */
  attach(chatId: ChatId, artifactId: string, attached: boolean): Promise<void>
  /** What the app's clipboard holds after a copy or cut in this chat's composer: those pills' items are spared by the sweep (`Attachables.sweepDetached`) until the next copy. */
  hold(chatId: ChatId, artifactIds: string[]): Promise<void>
  /** Deletes an Attachable and its files. */
  delete(sessionId: string, artifactId: string): Promise<void>
  /** Shows its main file in the OS file manager. */
  reveal(sessionId: string, artifactId: string): Promise<void>
  /** Data URL of an image inside its folder (a step screenshot), null when there is none. */
  image(sessionId: string, artifactId: string, file: string): Promise<string | null>
}

export interface AttachablesEvents {
  /** A session's Attachables, and which of them each chat's next message carries. */
  changed: { sessionId: string; artifacts: Attachable[]; attached: Record<ChatId, string[]> }
}

export const attachablesContract = defineContract<AttachablesCalls, AttachablesEvents>('attachables', {
  calls: { attach: 'invoke', hold: 'invoke', delete: 'invoke', reveal: 'invoke', image: 'invoke' },
  events: { changed: true }
})
