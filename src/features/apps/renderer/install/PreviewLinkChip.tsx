import type { ReactNode } from 'react'
import { BellIcon } from 'lucide-react'
import { appKey, type PreviewLinkTab } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { usePreviewNotifications } from '../../../notifications/renderer'
import { useArtifactReveal } from '@/lib/artifact-reveal'
import { requestPreviewTab } from './preview-tab-requests'

/**
 * A `renshi://preview/<artifact>/notifications` link in an answer (check_app hands it out): a chip that opens that app's
 * Notifications tab in the workspace, with its count live. Outside a session: plain text.
 */
export function PreviewLinkChip({ artifactId, tab, children }: { artifactId: string; tab: PreviewLinkTab; children: ReactNode }) {
  const target = useArtifactReveal()
  if (!target) return <>{children}</>
  return (
    <Button
      variant="outline"
      size="xs"
      className="mx-0.5 align-baseline"
      onClick={() => {
        requestPreviewTab(artifactId, tab)
        target.reveal(artifactId)
      }}
    >
      <BellIcon data-icon="inline-start" />
      {children}
      <PreviewCount holderId={appKey({ kind: 'artifact', sessionId: target.sessionId, artifactId })} />
    </Button>
  )
}

function PreviewCount({ holderId }: { holderId: string }) {
  const { items, app } = usePreviewNotifications(holderId)
  return app ? <span className="text-muted-foreground">· {items.length}</span> : null
}
