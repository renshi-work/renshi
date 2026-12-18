import { GlobeIcon, PlayIcon, SquareTerminalIcon } from 'lucide-react'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { WORKSPACE_TAB_LABELS } from '../../../shared/core/workspace-tabs'
import { SiteViewIcon } from '../../../features/browsers/renderer'
import type { LaunchItem } from '@/workspace/pills'
import type { DynamicWorkspaceTab } from '@/workspace/tab-entry'
import { WORKSPACE_TAB_ICONS } from '@/workspace/tabs'

/** A row of the launcher and of the + menu, as `launchItems` lists them over the apps' views. */
export type WorkspaceLaunchItem = LaunchItem<DynamicWorkspaceTab>

/** Its name: "New browser", a tab's label, a view's name (an app's or a site view's), "Terminal", "Run ‹the project's run command›". */
export function launchItemLabel(item: WorkspaceLaunchItem, runScript?: string): string {
  switch (item.kind) {
    case 'new-browser':
      return 'New browser'
    case 'tab':
      return WORKSPACE_TAB_LABELS[item.tab]
    case 'app':
    case 'site-view':
      return item.view.name
    case 'terminal':
      return 'Terminal'
    case 'run':
      return runScript ? `Run ${runScript}` : 'Run'
  }
}

/** Its icon (an app's view: its app's logo; a site view: its page's favicon, else the globe). */
export function LaunchItemIcon({ item }: { item: WorkspaceLaunchItem }) {
  switch (item.kind) {
    case 'new-browser':
      return <GlobeIcon />
    case 'tab': {
      const Icon = WORKSPACE_TAB_ICONS[item.tab]
      return <Icon />
    }
    case 'app':
      return item.view.icon()
    case 'site-view':
      return <SiteViewIcon view={item.view} />
    case 'terminal':
      return <SquareTerminalIcon />
    case 'run':
      return <PlayIcon />
  }
}

/** The keys of Terminal and Run (menu accelerators), printed in the + menu. */
export function launchItemKeys(item: WorkspaceLaunchItem): string | undefined {
  if (item.kind === 'terminal') return SHORTCUTS.toggleTerminal.keys
  if (item.kind === 'run') return SHORTCUTS.run.keys
  return undefined
}

/** A key for its row: names can repeat (a site view named as an app's view). */
export function launchItemKey(item: WorkspaceLaunchItem): string {
  switch (item.kind) {
    case 'tab':
    case 'app':
      return item.key
    case 'site-view':
      return `site-view:${item.view.id}`
    default:
      return item.kind
  }
}
