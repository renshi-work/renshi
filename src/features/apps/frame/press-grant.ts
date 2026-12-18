/**
 * The `picturePress` grant (`shared/frame.ts`) the calls made now carry: RichTextEditor's kit sets it while it hands the
 * app a picture the user pasted, dropped or picked (`frame/kit/rich-text-pictures.ts`), so the server.ts call or tool
 * that keeps it, made in that same task, runs in a chat's page as on the user's press. Only the parent's grant counts:
 * one it never gave, or used up, is no press.
 */
let current: string | undefined

/** Runs `run` with `grant` on the calls it makes before its first `await`. */
export function withPressGrant<T>(grant: string | null | undefined, run: () => T): T {
  const before = current
  current = grant ?? undefined
  try {
    return run()
  } finally {
    current = before
  }
}

/** The grant a call made now names: `{ grant }`, or nothing. */
export const pressGrant = (): { grant?: string } => (current ? { grant: current } : {})
