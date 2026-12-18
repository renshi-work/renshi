import { CircleAlertIcon, GlobeIcon, InfoIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { NO_PROFILE_ID } from '../../../shared/core/no-profile'
import { clipBrowserFate, type Clip } from '../shared'
import type { PillDetailsProps } from '@/attachables/kind'
import { useSettings } from '@/hooks/use-settings'
import { artifactFileUrl, shortUrl } from '@/lib/artifacts'
import { useOpenMeta } from '@/store/sessions/hooks'
import { clipBrowserLine, clipCutNote, clipHeading, type ClipFateLine } from './clip-card'

/** A selection's pictures shown in its card; more say "+n". */
const CARD_PICTURES = 4

/**
 * The hover card of a clip's pill: its picture (an image) or its words and pictures (a selection), the page it came
 * from, then what sending does with its browser (`clipBrowserFate`), or once sent, that it gave it.
 */
export function ClipAttachmentDetails({ attachable: clip, sessionId, chatId, unsent }: PillDetailsProps<Clip>) {
  const meta = useOpenMeta()
  const settings = useSettings()
  const chat = chatId && meta?.chats.find((c) => c.id === chatId)
  const browsers = meta?.browsers ?? []
  const fate: ClipFateLine | null =
    unsent && chat && meta
      ? {
          ...clipBrowserFate(clip, browsers, {
            id: chat.id,
            hasBrowser: chat.profile !== NO_PROFILE_ID,
            identities: (settings.projects[meta.project]?.browserIdentities ?? []).map((p) => p.identity)
          }),
          driver: browsers.find((b) => b.id === clip.browser.id)?.driver
        }
      : null
  const identityName = (id: string) => settings.browserIdentities.find((i) => i.id === id)?.name ?? 'Its identity'
  const line = clipBrowserLine(clip, unsent ? fate : null, {
    identity: identityName,
    chat: (id: ChatId) => meta?.chats.find((c) => c.id === id)?.name || 'Another chat'
  })
  const url = (file: string) => artifactFileUrl(sessionId, clip.id, file)
  const cutNote = clipCutNote(clip)
  const pictures = clip.clip === 'selection' ? clip.pictures : []
  const LineIcon = fate?.fate === 'given' ? (fate.identityNotGiven ? CircleAlertIcon : GlobeIcon) : fate ? InfoIcon : GlobeIcon

  return (
    <span className="flex w-60 flex-col gap-1.5">
      {clip.clip === 'image' && clip.pictures[0] && (
        <img src={url(clip.pictures[0].file)} alt="" className="max-h-40 w-full rounded-sm bg-muted object-contain" />
      )}
      <span className="flex flex-col gap-1 px-1">
        <span className="font-medium">{clipHeading(clip)}</span>
        {clip.text?.value && (
          <span className="line-clamp-4 border-l-2 border-border pl-2 wrap-break-word whitespace-pre-line text-muted-foreground">
            {clip.text.value}
          </span>
        )}
        {cutNote && <span className="text-muted-foreground">{cutNote}</span>}
        {pictures.length > 0 && (
          <span className="flex items-center gap-1">
            {pictures.slice(0, CARD_PICTURES).map((p) => (
              <img key={p.file} src={url(p.file)} alt="" className="h-10 max-w-20 rounded-sm bg-muted object-cover" />
            ))}
            {pictures.length > CARD_PICTURES && <span className="text-muted-foreground">+{pictures.length - CARD_PICTURES}</span>}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 border-t px-1 pt-1.5">
        <span className="truncate font-medium">{clip.page.title.trim() || shortUrl(clip.page.url) || 'A blank page'}</span>
        {clip.page.url && <span className="truncate text-muted-foreground">{shortUrl(clip.page.url)}</span>}
        <span className="truncate text-muted-foreground">{clip.browser.identity ? identityName(clip.browser.identity) : 'Private'}</span>
      </span>
      {line && (
        <span className="flex gap-1.5 rounded-md bg-muted p-1.5 text-muted-foreground">
          <LineIcon className={fate?.fate === 'given' && fate.identityNotGiven ? 'mt-px size-3 shrink-0 text-warning' : 'mt-px size-3 shrink-0'} />
          <span className="min-w-0 wrap-break-word">{line}</span>
        </span>
      )}
    </span>
  )
}
