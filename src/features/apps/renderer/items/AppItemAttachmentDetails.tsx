import type { AppItem } from '../../shared'

/**
 * The hover card of an app item's pill: its picture, the title whole, what it is and where it is from
 * ("Issue · In Review · High · from Linear"), then the start of what the agent gets, and the files that go with it.
 */
export function AppItemAttachmentDetails({ artifact, thumbnail }: { artifact: AppItem; thumbnail: string | null | undefined }) {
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
