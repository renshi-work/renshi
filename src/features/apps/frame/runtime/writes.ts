import type { FrameOps } from '../../shared/frame'

/** What the user did with what `write` gave: kept, thrown away, or asked again. */
export type WriteUse = FrameOps['writeOutcome']['outcome']

let tell: ((outcome: WriteUse) => void) | undefined

/** The page's link says where the editor's reports go (one page per frame). */
export const setWriteOutcomes = (to: ((outcome: WriteUse) => void) | undefined) => {
  tell = to
}

/**
 * For the kit's editor (SDK 1.6, Ask agent ✦): what the user did with the latest text `write` gave this page, counted by
 * Renshi (`app_write_outcome`), never the text. Nothing when no write answered since the last report.
 */
export function reportWriteOutcome(outcome: WriteUse) {
  tell?.(outcome)
}
