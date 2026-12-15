import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { projectAvatar } from '@/lib/project-avatar'
import { projectName } from '@/lib/sessions'
import { cn } from '@/lib/utils'
import { isNoProject } from '../../../shared/core/no-project'
import { NoProjectMark } from './NoProjectMark'

// Whole class names, so Tailwind finds them: index n-1 is the `project-<n>` colour.
const COLORS = [
  'bg-project-1 text-project-1-foreground',
  'bg-project-2 text-project-2-foreground',
  'bg-project-3 text-project-3-foreground',
  'bg-project-4 text-project-4-foreground',
  'bg-project-5 text-project-5-foreground',
  'bg-project-6 text-project-6-foreground',
  'bg-project-7 text-project-7-foreground',
  'bg-project-8 text-project-8-foreground'
]

const SIZES = {
  /** The session card's. */
  sm: 'size-4 rounded-sm text-3xs',
  /** The project chip's and its menu's. */
  md: 'size-5 rounded-md text-2xs'
}

/** The class names of a project colour (1–8), for a swatch drawn elsewhere. */
export const projectColorClass = (color: number) => COLORS[(color - 1) % COLORS.length]

/**
 * A project's two letters on its colour (lib/project-avatar.ts). `path` is a `Project.path` or a session's `project`:
 * a folder that is no longer a project still gets one, from its folder name; No project gets `NoProjectMark`.
 */
export function ProjectAvatar({ path, size = 'sm', className }: { path: string; size?: 'sm' | 'md'; className?: string }) {
  const project = useProjects().find((p) => p.path === path)
  const settings = useSettings().projects[path]?.avatar
  const { letters, color } = projectAvatar(project?.name ?? projectName(path), path, settings)
  if (isNoProject(path)) return <NoProjectMark size={size} className={className} />
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center font-mono leading-none font-bold tracking-wide select-none', SIZES[size], projectColorClass(color), className)}
    >
      {letters}
    </span>
  )
}
