import { Badge } from '@renshi/design/components/badge'
import type { PluginRef } from '../shared'
import type { PillDetailsProps } from '@/attachables/kind'
import { PluginIcon } from './PluginIcon'

/** The hover card of a plugin's pill: the plugin, what it does, and that Codex uses it for this message. */
export function PluginRefDetails({ attachable }: PillDetailsProps<PluginRef>) {
  const { plugin } = attachable
  return (
    <span className="flex w-64 max-w-full flex-col gap-1.5 px-1 pb-0.5">
      <span className="flex min-w-0 items-center gap-2">
        <PluginIcon plugin={plugin} size="md" className="size-4" />
        <span className="min-w-0 truncate font-medium">{plugin.displayName}</span>
        <Badge variant="secondary" className="ml-auto">
          Plugin
        </Badge>
      </span>
      {plugin.description && <span className="line-clamp-3 wrap-break-word text-muted-foreground">{plugin.description}</span>}
      <span className="flex items-center gap-1.5 border-t pt-1.5 text-muted-foreground">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-success" />
        Codex uses it for this message
      </span>
    </span>
  )
}
