import { useEffect, useState } from 'react'
import { appsClient } from './client'
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { ignore } from '@/lib/report'

/**
 * The projects each installed app is in, by installation id (main reads the apps' manifests): an app's skill is only in
 * those. Read again when the apps or the projects change; undefined until read.
 */
export function useAppProjects(): Record<string, string[]> | undefined {
  const apps = useSettings().apps
  const projects = useProjects()
  const [found, setFound] = useState<Record<string, string[]>>()
  useEffect(() => {
    let cancelled = false
    appsClient()
      .appProjects()
      .then((next) => !cancelled && setFound(next))
      .catch(ignore)
    return () => {
      cancelled = true
    }
  }, [apps, projects])
  return found
}

/** The projects an app's skill can be in (an app not installed yet, a preview's: every one). */
export const skillAppProjects = <P extends { path: string }>(projects: P[], app: string | undefined, appProjects: Record<string, string[]> | undefined): P[] =>
  app && appProjects?.[app] ? projects.filter((p) => appProjects[app].includes(p.path)) : projects
