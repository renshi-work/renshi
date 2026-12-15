import { CaretMenu } from './CaretMenu'
import type { KeyRelay, SlashItem, SlashMenuProps } from './note-editor'
import { cellAt } from './note-table'
import { cn } from '@/lib/utils'

/** The "/" block menu of the notepad (in a table cell, the table's actions). */
export function NoteSlashMenu({ menu, keys }: { menu: SlashMenuProps; keys: KeyRelay }) {
  const inTable = !!cellAt(menu.editor.state)
  return (
    <CaretMenu
      menu={menu}
      keys={keys}
      label={inTable ? 'Table' : 'Blocks'}
      className="w-64"
      itemKey={(item: SlashItem) => item.id}
      renderItem={(item: SlashItem) => (
        <>
          {item.description ? (
            <>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background">
                <item.icon className="size-4" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{item.title}</span>
                <span className="truncate text-xs text-muted-foreground">{item.description}</span>
              </span>
            </>
          ) : (
            <>
              <item.icon className={cn('size-4 shrink-0', item.destructive ? 'text-destructive' : 'text-muted-foreground')} aria-hidden />
              <span className={cn('min-w-0 flex-1 truncate', item.destructive && 'text-destructive')}>{item.title}</span>
            </>
          )}
          {item.shortcut && <span className="font-mono text-xs text-muted-foreground">{item.shortcut}</span>}
        </>
      )}
    >
      <div className="px-2 py-1.5 text-sm text-muted-foreground">{inTable ? 'No matching actions' : 'No matching blocks'}</div>
    </CaretMenu>
  )
}
