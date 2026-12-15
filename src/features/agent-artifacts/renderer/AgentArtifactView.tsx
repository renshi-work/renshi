import type { ReactNode } from 'react'
import type { AgentArtifact } from '../shared'
import { DetailHeader, type DetailActionsProps } from '@/workspace/list-tab/DetailHeader'
import { baseName } from '@/workspace/list-tab'

/**
 * One agent artifact with the header the list tabs share (DetailHeader; the title renames), above
 * its body: the lone document of a session, or the open artifact in the tree and strip layouts. With
 * a file or folder inside a folder open, the header is titled by its name (the tree or the strip
 * shows where it is; the folder renames from the ⋯ menu). Beside the tree the title is left out
 * (the selected row already names it, and renames with F2 or ⋯): the header is the actions alone.
 */
export function AgentArtifactView({
  artifact,
  open,
  actions,
  onRename,
  onBack,
  facts,
  inTree,
  showList,
  children
}: {
  artifact: AgentArtifact
  /** A file or folder open inside a folder, relative to it; null for the artifact itself. */
  open?: string | null
  /** The Comments toggle, Attach and the ⋯ menu (built by ArtifactsPanel). */
  actions: DetailActionsProps
  onRename: () => void
  /** Back to the list. */
  onBack?: () => void
  /** The line under the title (an app being built: its key's state). */
  facts?: ReactNode
  /** Shown beside the tree, which names it already. */
  inTree?: boolean
  /** The list is hidden: the button that brings it back, before the title. */
  showList?: ReactNode
  /** AgentArtifactBody. */
  children: ReactNode
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {open ? (
        <DetailHeader onBack={onBack} icon={showList} title={baseName(open)} titleHidden={inTree} borderless {...actions} />
      ) : (
        <DetailHeader onBack={onBack} icon={showList} title={artifact.title} onTitleClick={onRename} facts={facts} titleHidden={inTree} borderless {...actions} />
      )}
      {children}
    </div>
  )
}
