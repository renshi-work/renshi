import type { AppItem } from '../../shared'
import { AppLogo } from '../AppLogo'
import { useAppIcon } from '../use-app-icons'

/** How many of a set's first rows the card lists. */
const CARD_ROWS = 5

const counted = (count: number, noun = 'item') => `${count.toLocaleString()} ${count === 1 ? noun : `${noun}s`}`
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * The hover card of an app item's pill: its picture, the title whole, what it is and where it is from
 * ("Issue · In Review · High · from Linear"), then the start of what the agent gets, and the files that go with it.
 */
export function AppItemAttachmentDetails({ artifact, thumbnail }: { artifact: AppItem; thumbnail: string | null | undefined }) {
  if (artifact.item.set) return <SetDetails artifact={artifact} />
  const { item, leftOut } = artifact
  const facts = [item.kind, item.meta, `from ${artifact.installation?.name ?? artifact.app.name}`].filter(Boolean).join(' · ')
  const files = item.files?.map((file) => file.split('/').pop()).join(', ')
  return (
    <span className="flex w-72 flex-col gap-1 px-1 pb-0.5">
      {thumbnail && <img src={thumbnail} alt="" className="max-h-40 w-full rounded-sm object-contain" />}
      <span className="font-medium wrap-break-word">
        {item.key && <span className="font-mono">{item.key} </span>}
        {item.title}
      </span>
      <span className="text-muted-foreground">{facts}</span>
      {item.text.trim() && <span className="line-clamp-4 whitespace-pre-line text-muted-foreground">{item.text.trim()}</span>}
      {files && <span className="line-clamp-2 wrap-break-word text-muted-foreground">With {files}</span>}
      {leftOut?.map((line) => (
        <span key={line} className="wrap-break-word text-muted-foreground">
          Not attached: {line}
        </span>
      ))}
    </span>
  )
}

/**
 * A selection's or a search's card (SDK 1.6, `AppItemData.set`): what it is and when it was taken, the query, how many
 * and where, its first rows, and what the agent gets of it.
 */
function SetDetails({ artifact }: { artifact: AppItem }) {
  const { item } = artifact
  const set = item.set!
  const appName = artifact.installation?.name ?? artifact.app.name
  const icon = useAppIcon(artifact.app.id)
  const at = clock(set.at)
  const rows = set.rows.slice(0, CARD_ROWS)
  const more = set.count - rows.length
  return (
    <span className="flex w-80 flex-col gap-1.5 px-1 pb-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <AppLogo icon={icon} name={appName} size="xs" />
        <span className="min-w-0 truncate font-medium">{item.title}</span>
        <span className="ml-auto shrink-0 text-muted-foreground">as of {at}</span>
      </span>
      {set.query && <span className="line-clamp-2 font-mono text-xs wrap-break-word">{set.query}</span>}
      <span className="text-muted-foreground">{[counted(set.count, set.noun), set.scope].filter(Boolean).join(' · ')}</span>
      {rows.length > 0 && (
        <span className="flex flex-col gap-0.5 border-t pt-1.5">
          {rows.map((row) => (
            <span key={row.id} className="flex min-w-0 gap-1.5">
              <span className="min-w-0 truncate">{row.title}</span>
              {row.line && <span className="min-w-0 shrink-0 truncate text-muted-foreground">{row.line}</span>}
            </span>
          ))}
          {more > 0 && <span className="text-muted-foreground">and {more.toLocaleString()} more</span>}
        </span>
      )}
      <span className="border-t pt-1.5 text-xs text-muted-foreground">
        The agent gets {set.query ? 'the query, ' : ''}the count and the first {set.rows.length === 1 ? 'row' : `${set.rows.length} rows`}, as they were at {at}.
        {more > 0 && (set.rest ? ` It can read the rest with ${appName}’s tools.` : ` It cannot read the rest without ${appName}’s tools.`)}
      </span>
    </span>
  )
}
