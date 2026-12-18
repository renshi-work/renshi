import { foundParts, type TextPart } from './found'

/**
 * A search result's name, what matches `query` in bold, then where it is in a smaller muted line that is cut first: its
 * folder (Files), or `where` when given (Artifacts and Uploads: the item, then the folder inside it).
 */
export function FoundName({ path, query, where }: { path: string; query: string; where?: string }) {
  const { name, folder } = foundParts(path, query)
  return (
    <>
      <Parts parts={name} />
      {where ? (
        <span className="ml-2 text-xs text-muted-foreground">{where}</span>
      ) : (
        folder.length > 0 && (
          <span className="ml-2 text-xs text-muted-foreground">
            <Parts parts={folder} />
          </span>
        )
      )}
    </>
  )
}

const Parts = ({ parts }: { parts: TextPart[] }) =>
  parts.map((part, i) =>
    part.hit ? (
      <span key={i} className="font-semibold">
        {part.text}
      </span>
    ) : (
      part.text
    )
  )
