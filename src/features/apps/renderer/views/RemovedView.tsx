import type { AppInstallation, AppView } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings } from '@/hooks/use-settings'
import { placeName } from '@/lib/sessions'
import { AppLogo } from '../AppLogo'
import { useAppIcon } from '../use-app-icons'
import { shownAgain } from './removed-views'

/** What a session's open tab shows once its view left the project (`removedViews`). */
export function RemovedView({ installation, view, project }: { installation: AppInstallation; view: AppView; project: string }) {
  const projects = useProjects()
  const icon = useAppIcon(installation.app)
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia>
          <AppLogo icon={icon} name={installation.name} size="lg" />
        </EmptyMedia>
        <EmptyTitle>
          {view.name} was removed from {placeName(project, projects)}
        </EmptyTitle>
        <EmptyDescription>What it saved is kept.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" onClick={() => saveSettings({ type: 'app.view.save', installation: installation.id, view: shownAgain(installation, view, project) })}>
          Show it here again
        </Button>
      </EmptyContent>
    </Empty>
  )
}
