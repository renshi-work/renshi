import { PanelLeftIcon, PanelTopIcon } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { setListLayout, useListLayout } from './use-list-layout'
import type { ListLayout } from './item-tree'

const OPTIONS: Array<{ value: ListLayout; label: string; icon: typeof PanelLeftIcon }> = [
  { value: 'tree', label: 'List on the side', icon: PanelLeftIcon },
  { value: 'strip', label: 'List on top', icon: PanelTopIcon }
]

/**
 * Tree on the side or strip on top, after the workspace's pills on the session bar while the
 * Artifacts or Uploads tab shows (one choice for both). One is always on. Like the rest of the bar, no tooltips: each
 * segment names itself through its `aria-label`, and the command palette lists the switch with its shortcut.
 */
export function ListLayoutToggle({ className }: { className?: string }) {
  const layout = useListLayout()
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      value={layout}
      // Never deselect: one of the two is always on.
      onValueChange={(v) => v && setListLayout(v as ListLayout)}
      aria-label="List layout"
      className={className}
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => (
        <ToggleGroupItem key={value} value={value} aria-label={label}>
          <Icon />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
