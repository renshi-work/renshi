import type { SessionInfo } from '@renshi/app-sdk'
import { projectEnvironments } from '../../../shared/core/environments'
import { isNoProject } from '../../../shared/core/no-project'
import type { ProjectSettings } from '../../../shared/core/projects'

/** What an app with `"session": true` reads of a session (`useSession()`, its server.ts's `session`): its part of core's `SessionMeta`. */
export function sessionInfo(
  { id, title, project, cwd, environment }: { id: string; title: string; project: string; cwd: string; environment?: { id: string } },
  settings: ProjectSettings | undefined,
  branch: string | undefined
): SessionInfo {
  // No project: the folder made for the session stands for it, with no environment.
  const none = isNoProject(project)
  const environments = none ? [] : projectEnvironments(settings)
  return {
    id,
    title,
    project: none ? cwd : project,
    ...(branch && { branch }),
    environments: environments.map(({ id, name }) => ({ id, name, ...(id === environment?.id && { session: true }) }))
  }
}
