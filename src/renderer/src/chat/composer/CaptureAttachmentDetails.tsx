import type { PillDetailsProps } from '@/attachables/kind'

/**
 * The hover card of most pills (captures, tests, downloads, agent artifacts and the parts of folders): its picture,
 * kind, one line about it and where clicking shows it. A kind may word the first two lines its own way (`heading`,
 * `summary`) and name what goes wrong in it (`problem`: "failure" unless told).
 */
export function CaptureAttachmentDetails<A>({
  attachable,
  kind,
  thumbnail,
  problems,
  heading = kind.label,
  summary = kind.summary(attachable),
  problem = 'failure'
}: PillDetailsProps<A> & { heading?: string; summary?: string; problem?: string }) {
  return (
    <>
      {thumbnail && <img src={thumbnail} alt="" className="w-56 rounded-sm" />}
      <span className="flex max-w-56 flex-col gap-0.5 px-1 pb-0.5">
        <span className="font-medium">
          {heading}
          {problems > 0 && ` · ${problems} ${problem}${problems === 1 ? '' : 's'}`}
        </span>
        <span className="line-clamp-3 text-muted-foreground">{summary}</span>
        <span className="text-muted-foreground">Click to view it in {kind.tabLabel(attachable)}</span>
      </span>
    </>
  )
}
