import { Badge } from '@renshi/design/components/badge'
import { AppTile } from '@/components/AppTile'
import { cn } from '@/lib/utils'
import { AgentMark } from '../../agents/renderer'
import type { AppSkill } from '../shared'

/** Whose skill a built-in, a ChatGPT one or an app's is: "Testing", "ChatGPT", "Renshi". */
export const skillOwner = (skill: AppSkill) => skill.app?.name ?? (skill.chatgpt ? 'ChatGPT' : 'Renshi')

/** ChatGPT as a skill's source: OpenAI's mark (Codex's, AgentMark) on a tile in the text colour, an app's logo's size; `muted` faded (not signed in). */
export function ChatgptMark({ size = 'xs', muted = false }: { size?: 'xs' | 'sm'; muted?: boolean }) {
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center rounded-sm bg-foreground text-background', size === 'xs' ? 'size-3.5' : 'size-4', muted && 'opacity-50')}>
      <AgentMark provider="codex" className={size === 'xs' ? 'size-2.5' : 'size-3'} />
    </span>
  )
}

/** Where a skill comes from: its app, ChatGPT, or Built-in. One of the user's own has none, a copy says whose it replaces. */
export function SkillTag({ skill, replaces }: { skill: AppSkill; replaces?: AppSkill }) {
  if (replaces) return <Badge variant="outline">Replaces {skillOwner(replaces)}&apos;s</Badge>
  if (skill.builtin) return <Badge variant="secondary">Built-in</Badge>
  if (skill.chatgpt) {
    return (
      <Badge variant="secondary">
        <ChatgptMark />
        ChatGPT
      </Badge>
    )
  }
  if (!skill.app) return null
  return (
    <Badge variant="secondary">
      <AppTile icon={skill.app.icon} name={skill.app.name} size="xs" />
      {skill.app.name}
    </Badge>
  )
}
