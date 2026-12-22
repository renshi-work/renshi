import type { ReactNode } from 'react'
import { Badge } from '@renshi/design/components/badge'
import { Card } from '@renshi/design/components/card'
import { Switch } from '@renshi/design/components/switch'
import { SKILL_NAME, type AppSkill } from '../shared'
import { SkillTag } from './SkillTag'
import { saveSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'

/** The card a list of skills is in (Settings → Skills, the Skills tab of an app). */
export function SkillRows({ children }: { children: ReactNode }) {
  return <Card padding="none">{children}</Card>
}

/** Switches a skill on or off for every session. */
export function SkillSwitch({ skill, on }: { skill: AppSkill; on: boolean }) {
  return <Switch checked={on} aria-label={`${skill.name} on`} onCheckedChange={(enabled) => saveSettings({ type: 'skill.enable', id: skill.id, enabled })} />
}

/**
 * A skill in a list: its name, where it comes from, when it is used, and its switch (`control` in its place). The row
 * opens it; `children` go under it (a project's values).
 */
export function SkillRow({
  skill,
  on,
  replaces,
  tag = true,
  left,
  badge,
  control,
  dimmed = !on,
  onOpen,
  children
}: {
  skill: AppSkill
  on: boolean
  replaces?: AppSkill
  /** False in its app's own list: only a copy that replaces one says so. */
  tag?: boolean
  /** Why the agents do not get it, for an app's skill left out: it stands in the switch's place. */
  left?: string
  /** After its tag. */
  badge?: ReactNode
  /** In the switch's place. */
  control?: ReactNode
  dimmed?: boolean
  onOpen: () => void
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col border-b last:border-0">
      <div className="flex items-center gap-4 pr-4 hover:bg-muted/50">
        <button
          type="button"
          onClick={onOpen}
          className={cn('flex min-w-0 flex-1 cursor-default flex-col gap-1 rounded-lg py-3 pl-4 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset', (dimmed || left) && 'opacity-60')}
        >
          <span className="flex min-h-5 items-center gap-2">
            <span className="truncate text-sm font-medium">{skill.name || 'Untitled skill'}</span>
            {(tag || replaces) && <SkillTag skill={skill} replaces={replaces} />}
            {!SKILL_NAME.test(skill.name) && <Badge variant="warning">Invalid name</Badge>}
            {badge}
          </span>
          <span className="line-clamp-2 text-sm text-muted-foreground">{skill.description || 'It does not say when to use it.'}</span>
          {left && <span className="text-sm">{left}</span>}
        </button>
        {!left && (control ?? <SkillSwitch skill={skill} on={on} />)}
      </div>
      {children}
    </div>
  )
}
