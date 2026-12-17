import { ExternalLinkIcon } from 'lucide-react'
import { Kbd } from '@renshi/design/components/kbd'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { shortcutLabel } from '@/lib/shortcuts'
import { SettingRow } from '@/settings/SettingRow'
import type { LinksOpenIn } from '../shared'
import { BrowserKindMark } from './BrowserKindMark'
import { LINKS_ROW } from './link-browsers'

/** The menu's values: the two fixed choices, else an identity's id. */
const choiceOf = (value: string): LinksOpenIn => (value === 'main' || value === 'private' ? { kind: value } : { kind: 'identity', identity: value })

/**
 * Where the links of the chats open: the computer's default browser (by name), or Renshi's on Private or an identity.
 * After the identity was deleted it shows Private and says why, until the user picks again, Private included.
 */
export function OpenLinksIn({ mainBrowser }: { mainBrowser: string | null }) {
  const { linksOpenIn, browserIdentities } = useSettings()
  const value = linksOpenIn.kind === 'identity' ? linksOpenIn.identity : linksOpenIn.kind
  const deleted = linksOpenIn.kind === 'private' ? linksOpenIn.deleted : undefined
  const pick = (next: string) => saveSettings({ type: 'links.open-in', to: choiceOf(next) })
  const name = browserIdentities.find((i) => i.id === value)?.name ?? 'Private'

  return (
    <SettingRow
      id={LINKS_ROW}
      label="Open links in"
      description={
        <>
          For links in a chat, and in pages that MCP servers show there. <Kbd>{shortcutLabel('mod')}</Kbd>-click a chat link to open it in {value === 'main' ? <>Renshi&apos;s</> : 'your main'} browser instead.
          {deleted !== undefined && (
            <span className="mt-1.5 block text-foreground">{deleted ? <>&ldquo;{deleted}&rdquo;</> : 'That identity'} was deleted. Links open in a Private browser.</span>
          )}
        </>
      }
    >
      <Select value={value} onValueChange={pick}>
        <SelectTrigger className="w-64 *:data-[slot=select-value]:min-w-0" aria-label="Open links in">
          <SelectValue>
            {value === 'main' ? <ExternalLinkIcon /> : <BrowserKindMark kind={linksOpenIn.kind === 'identity' ? 'identity' : 'private'} />}
            <span className="truncate">{value === 'main' ? ['Main browser', mainBrowser].filter(Boolean).join(' · ') : `Renshi's browser · ${name}`}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          <SelectGroup>
            <SelectItem value="main">
              <ExternalLinkIcon />
              Main browser
              {/* Grey under the focus too, where a menu's rows turn to one colour. */}
              {mainBrowser && <span className="text-muted-foreground!">{mainBrowser}</span>}
            </SelectItem>
          </SelectGroup>
          <SelectSeparator className="m-0" />
          <SelectGroup>
            <SelectLabel>Renshi&apos;s browser</SelectLabel>
            <SelectItem
              value="private"
              // The menu says nothing when its value is picked again: that is how the user answers a deleted identity.
              {...(deleted !== undefined && {
                onPointerUp: () => pick('private'),
                onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && pick('private')
              })}
            >
              <ItemMark kind="private" />
              Private
            </SelectItem>
            {browserIdentities.map((i) => (
              <SelectItem key={i.id} value={i.id}>
                <ItemMark kind="identity" />
                <span className="truncate">{i.name}</span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </SettingRow>
  )
}

/** A browser's mark, in the box of the menu's icons. */
const ItemMark = ({ kind }: { kind: 'private' | 'identity' }) => (
  <span className="flex w-4 shrink-0 justify-center">
    <BrowserKindMark kind={kind} />
  </span>
)
