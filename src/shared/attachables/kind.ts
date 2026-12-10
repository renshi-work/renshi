/**
 * What every process knows of one Attachable kind (docs/adr/0002). A leaf: a feature defines its kinds against it
 * (`downloadSharedKind`…), and core lists them all in `SHARED_KINDS` (shared/attachables/index.ts), which features
 * never import.
 */
export interface SharedKind<A> {
  /** Its name on its pill, its chip and in the message the agent reads. */
  title(a: A): string
  /** The page it was captured on; none: ''. */
  pageUrl?(a: A): string
  /** How many things went wrong in it (a recording's page errors, a batch's failed tests); none: 0. */
  problems?(a: A): number
  /** It only exists to go out with one message: deleted once taken off unsent (`Attachables.sweepDetached`). */
  singleUse: boolean
  /**
   * It goes out with one message of the chat it was made in: once sent, or in another chat, a pasted copy of its pill
   * is only words.
   */
  chatBound: boolean
  /**
   * Why it does not reach the agent (an upload too large to copy): its place in the message says "(not sent: …)" and
   * it gets no section. Undefined: it goes out.
   */
  withheld?(a: A): string | undefined
  /** Its short handle a chat may be named after (an app item's "ACM-142"); none: undefined. */
  key?(a: A): string | undefined
  /**
   * It records the chat it was made for (`capturedIn`), set when a new chat adopts it. False for a test batch, whose
   * chat is the one that started it (`startedBy`, set by the tests slice).
   */
  recordsChat: boolean
  /** It moves with a session made again elsewhere (`sessionMovable`: apps' items in an unsent first message). */
  movesWithSession: boolean
}
