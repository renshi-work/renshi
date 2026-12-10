import type { AppItem } from '../../shared'

/**
 * The hover card of an app item's pill: the title whole, what it is and where it is from
 * ("Issue · In Review · High · from Linear"), then the start of what the agent gets.
 */
export function AppItemAttachmentDetails({ artifact }: { artifact: AppItem }) {
  const { item } = artifact
  const facts = [item.kind, item.meta, `from ${artifact.installation?.name ?? artifact.app.name}`].filter(Boolean).join(' · ')
  return (
    <span className="flex w-72 flex-col gap-1 px-1 pb-0.5">
      <span className="font-medium wrap-break-word">
        {item.key && <span className="font-mono">{item.key} </span>}
        {item.title}
      </span>
      <span className="text-muted-foreground">{facts}</span>
      {item.text.trim() && <span className="line-clamp-4 whitespace-pre-line text-muted-foreground">{item.text.trim()}</span>}
    </span>
  )
}
