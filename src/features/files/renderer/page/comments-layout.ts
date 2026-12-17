/** From this pane width the Comments panel sits beside the text; below it, under the text. */
export const BESIDE_FROM = 672

/**
 * Where the Comments panel goes in a pane `paneWidth` px wide (0: not measured yet, taken as wide): beside the text,
 * under it, or under it as a short fixed block when it has no thread to show (`hasThreads` false), with no edge to drag.
 * Beside, an empty panel keeps its place.
 */
export function commentsLayout(paneWidth: number, hasThreads: boolean): 'beside' | 'under' | 'under-empty' {
  if (paneWidth === 0 || paneWidth >= BESIDE_FROM) return 'beside'
  return hasThreads ? 'under' : 'under-empty'
}
