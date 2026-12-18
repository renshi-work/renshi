import { useRef, useState } from 'react'
import { ChevronDownIcon, ExternalLinkIcon, FolderIcon, LinkIcon, PlusIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { PasteStoreLink } from './PasteStoreLink'

/**
 * Add extension (4b): the Chrome Web Store (a tab on the identity), a pasted store link (4c, a field under the button)
 * or a folder of one's own (Load unpacked, the OS's picker). Each way ends in the same consent.
 */
export function AddExtensionMenu({ onStore, onLink, onFolder }: { onStore: () => void; onLink: (link: string) => Promise<void>; onFolder: () => void }) {
  const [pasting, setPasting] = useState(false)
  // The field opens once the menu has handed the focus back (it would close at once otherwise).
  const picked = useRef(false)
  return (
    <DropdownMenu>
      <PasteStoreLink open={pasting} onOpenChange={setPasting} onLink={onLink}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="self-start">
            <PlusIcon data-icon="inline-start" />
            Add extension
            <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
      </PasteStoreLink>
      <DropdownMenuContent
        align="start"
        className="w-58"
        onCloseAutoFocus={(e) => {
          if (!picked.current) return
          picked.current = false
          e.preventDefault()
          setPasting(true)
        }}
      >
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onStore}>
            <ExternalLinkIcon />
            Chrome Web Store
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => (picked.current = true)}>
            <LinkIcon />
            Paste a store link…
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onFolder}>
            <FolderIcon />
            Load unpacked folder…
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
