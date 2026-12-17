import type { SharedKind } from '../../../shared/attachables/kind'
import { appItemTitle, problemCount } from '../../../shared/core/app-items'
import type { AppItem } from './types'

/** The app-item kind of Attachable (an item an app handed to a chat), as every process sees it. */
export const appItemSharedKind: SharedKind<AppItem> = {
  title: (a) => appItemTitle(a.item),
  // What the app said went wrong in it (a batch's failed tests): the pill's red dot.
  problems: (a) => problemCount(a.item.problems),
  singleUse: true,
  chatBound: true,
  key: (a) => a.item.key || undefined,
  recordsChat: true,
  movesWithSession: true
}
