import { Fragment } from 'react'
import { ContextMenuGroup, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut } from '@renshi/design/components/context-menu'
import { shortcutLabel } from '@/lib/shortcuts'
import type { PageMenuItem } from './types'

/** The entries of a file's ⋯ menu in a right-click menu (its row in a tree): the same groups, a line between them. */
export function PageContextItems({ groups }: { groups: PageMenuItem[][] }) {
  return groups
    .filter((group) => group.length > 0)
    .map((group, i) => (
      <Fragment key={i}>
        {i > 0 && <ContextMenuSeparator />}
        <ContextMenuGroup>
          {group.map((item) => (
            <ContextMenuItem key={item.label} variant={item.destructive ? 'destructive' : 'default'} disabled={item.disabled} onSelect={item.onSelect}>
              <item.icon />
              {item.label}
              {item.keys && <ContextMenuShortcut>{shortcutLabel(item.keys)}</ContextMenuShortcut>}
            </ContextMenuItem>
          ))}
        </ContextMenuGroup>
      </Fragment>
    ))
}
