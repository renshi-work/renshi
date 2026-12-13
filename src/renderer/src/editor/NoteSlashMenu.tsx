import { CaretMenu } from './CaretMenu'
import type { KeyRelay, NoteBlock, SlashMenuProps } from './note-editor'

/** The "/" block menu of the notepad. */
export function NoteSlashMenu({ menu, keys }: { menu: SlashMenuProps; keys: KeyRelay }) {
  return (
    <CaretMenu
      menu={menu}
      keys={keys}
      label="Blocks"
      className="w-64"
      itemKey={(block: NoteBlock) => block.id}
      renderItem={(block: NoteBlock) => (
        <>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-background">
            <block.icon className="size-4" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate">{block.title}</span>
            <span className="truncate text-xs text-muted-foreground">{block.description}</span>
          </span>
          {block.shortcut && <span className="font-mono text-xs text-muted-foreground">{block.shortcut}</span>}
        </>
      )}
    >
      <div className="px-2 py-1.5 text-sm text-muted-foreground">No matching blocks</div>
    </CaretMenu>
  )
}
