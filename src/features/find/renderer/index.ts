/** The Find feature in the renderer: what the rest of the renderer may use (see ../CLAUDE.md). */
export {
  FIND_LIMIT,
  NO_RESULT,
  countLabel,
  coveredTop,
  findHost,
  forwardToFind,
  matchBlock,
  registerFindHost,
  reveal,
  setFindMemory,
  setFindScopeHidden,
  type FindCommand,
  type FindForward,
  type FindHost,
  type FindResult,
  type FindTarget,
  type TextMatch
} from './find'
export { FindBar } from './FindBar'
export { useFind } from './use-find'
export { useDomFind } from './use-dom-find'
