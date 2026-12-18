import { useState } from 'react'
import { Maximize2Icon } from 'lucide-react'
import { captureTitle, type Clip } from '../shared'
import { ArtifactLightbox } from '@/components/ArtifactLightbox'
import { PageLink } from '@/components/PageLink'
import { useSettings } from '@/hooks/use-settings'
import { artifactFileUrl } from '@/lib/artifacts'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { DetailSection } from '@/workspace/list-tab/DetailSection'
import { TechnicalDetails } from '@/workspace/list-tab/TechnicalDetails'
import { clipCutNote } from './clip-card'

/**
 * A clip in Captures (`CaptureView`): its pictures (each opens full size), its words, the page it came from, and under
 * "Technical details" the browser and identity it was taken in.
 */
export function ClipDetails({ sessionId, clip }: { sessionId: string; clip: Clip }) {
  const { browserIdentities } = useSettings()
  const [lightbox, setLightbox] = useState<number | null>(null)
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set())
  const title = captureTitle(clip)
  const cutNote = clipCutNote(clip)
  const identity = clip.browser.identity && (browserIdentities.find((i) => i.id === clip.browser.identity)?.name ?? clip.browser.identity)

  const pictures = (
    <div className="flex flex-wrap gap-2 px-1.5">
      {clip.pictures.map((p, i) =>
        missing.has(p.file) ? (
          <span key={p.file} className="flex h-24 w-36 items-center justify-center rounded-lg border bg-muted text-xs text-muted-foreground">
            The picture is missing
          </span>
        ) : (
          <button
            key={p.file}
            type="button"
            aria-label="View the picture full size"
            className="group/shot relative max-w-full overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            onClick={() => setLightbox(i)}
          >
            <img
              src={artifactFileUrl(sessionId, clip.id, p.file)}
              alt=""
              className={clip.clip === 'image' ? 'max-h-120 max-w-full object-contain' : 'max-h-40 max-w-full object-contain'}
              onError={() => setMissing((s) => new Set(s).add(p.file))}
            />
            <span className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-md border bg-background/90 text-muted-foreground opacity-0 group-hover/shot:opacity-100 group-focus-visible/shot:opacity-100">
              <Maximize2Icon className="size-3.5" />
            </span>
          </button>
        )
      )}
    </div>
  )

  return (
    <>
      {clip.clip === 'image' ? (
        pictures
      ) : (
        <>
          {clip.text?.value && (
            <DetailSection title="Text">
              <p className="mx-1.5 border-l-2 border-border pl-3 text-sm wrap-break-word whitespace-pre-wrap">{clip.text.value}</p>
              {cutNote && <p className="px-1.5 pt-1 text-xs text-muted-foreground">{cutNote}</p>}
            </DetailSection>
          )}
          {clip.pictures.length > 0 && (
            <DetailSection title="Pictures" count={clip.pictures.length}>
              {pictures}
            </DetailSection>
          )}
        </>
      )}

      <DetailSection title="Page">
        <div className="flex flex-col gap-0.5 px-1.5 text-sm">
          {clip.page.title.trim() && <span className="font-medium wrap-break-word">{clip.page.title}</span>}
          <span className="text-xs text-muted-foreground">
            <PageLink url={clip.page.url} />
          </span>
        </div>
      </DetailSection>

      <TechnicalDetails>
        <DetailFacts
          rows={[
            ['Browser', clip.browser.name],
            ['Identity', identity || 'Private'],
            ['Page', clip.page.url && <PageLink key="page" url={clip.page.url} />],
            ['Title', clip.page.title],
            ['Pictures', clip.pictures.map((p) => `${p.file} (${p.width}×${p.height} px)`).join(', ')],
            ['Text', clip.text && `${clip.text.value.length} characters${clip.text.cut ? ', cut' : ''}`]
          ]}
        />
      </TechnicalDetails>

      <ArtifactLightbox
        sessionId={sessionId}
        artifactId={clip.id}
        images={clip.pictures.map((p) => ({ file: p.file, title, description: clip.page.url }))}
        index={lightbox}
        onIndexChange={setLightbox}
      />
    </>
  )
}
