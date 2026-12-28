import { PlugIcon } from 'lucide-react'
import type { CodexPlugin } from '../shared'
import { AppTile } from '@/components/AppTile'
import { cn } from '@/lib/utils'

/**
 * A Codex plugin's icon (its composer icon or logo, a data URL), rounded like an app's logo at that `size`; without
 * one, a plug (`className` sizes it).
 */
export function PluginIcon({ plugin, size = 'sm', className }: { plugin: CodexPlugin; size?: 'sm' | 'md'; className?: string }) {
  if (plugin.icon) return <AppTile icon={plugin.icon} name={plugin.displayName} size={size} />
  return <PlugIcon aria-hidden className={cn('shrink-0 text-muted-foreground', className)} />
}
