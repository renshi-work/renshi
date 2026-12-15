import { Spinner } from '@renshi/design/components/spinner'
import { CaretMenu } from './CaretMenu'
import type { MentionMenuProps, MentionOption } from './mentions'
import type { KeyRelay } from './note-editor'

/** The "@" menu: the people the owner's search found for what follows "@". */
export function NoteMentionMenu({ menu, keys }: { menu: MentionMenuProps; keys: KeyRelay }) {
  return (
    <CaretMenu
      menu={menu}
      keys={keys}
      label="People"
      className="w-72"
      itemKey={(option: MentionOption) => option.id}
      renderItem={(option: MentionOption) => (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">{option.label}</span>
          {option.detail && <span className="truncate text-xs text-muted-foreground">{option.detail}</span>}
        </span>
      )}
    >
      <div role="status" className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
        {menu.loading ? (
          <>
            <Spinner />
            Searching…
          </>
        ) : (
          (menu.failed ?? 'No one found')
        )}
      </div>
    </CaretMenu>
  )
}
