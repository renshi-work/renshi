import type { SharedKind } from '../../../shared/attachables/kind'
import type { Download } from '.'
import { downloadName } from './name'

/** The download kind of Attachable, as every process sees it. */
export const downloadSharedKind: SharedKind<Download> = {
  title: downloadName,
  pageUrl: (a) => a.page.url,
  problems: (a) => (a.state === 'interrupted' ? 1 : 0),
  singleUse: false,
  chatBound: false,
  recordsChat: true,
  movesWithSession: false
}

export const isDownload = (a: { kind: string }): a is Download => a.kind === 'download'
