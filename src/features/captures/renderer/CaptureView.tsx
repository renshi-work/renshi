import { useEffect, useRef, useState } from 'react'
import {
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CopyIcon,
  GlobeIcon,
  KeyboardIcon,
  ListIcon,
  Maximize2Icon,
  MousePointerClickIcon,
  MoveIcon,
  PencilIcon,
  SquareCheckIcon,
  TextCursorInputIcon,
  VideoOffIcon
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { captureTitle, type Annotation, type Capture, type Recording, type RecordingStep, type RecordingStepKind, type Screenshot } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton } from '@renshi/design/components/code-block'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Skeleton } from '@renshi/design/components/skeleton'
import { ArtifactLightbox } from '@/components/ArtifactLightbox'
import type { LightboxImage } from '@/components/ArtifactLightbox'
import { CopyField } from '@/components/CopyField'
import { DetailBody } from '@/workspace/list-tab/DetailBody'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { DetailHeader } from '@/workspace/list-tab/DetailHeader'
import { DetailSection } from '@/workspace/list-tab/DetailSection'
import { PageLink } from '@/components/PageLink'
import { TechnicalDetails } from '@/workspace/list-tab/TechnicalDetails'
import { useArtifactImage } from '@/hooks/use-artifact-image'
import { artifactFileUrl, attachableTime, dataUrlBytes, shortUrl } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { capturesClient } from './client'
import { formatDuration, screenshotExtent } from './lib'
import { CaptureIcon } from './CaptureIcon'
import { clipHeading } from './clip-card'
import { ClipDetails } from './ClipDetails'
import { ScreenshotEditor, type ScreenshotStart } from './ScreenshotEditor'
import { attachablesClient, systemClient } from '@/lib/clients'


const STEP_ICONS: Record<RecordingStepKind, LucideIcon> = {
  navigate: GlobeIcon,
  click: MousePointerClickIcon,
  fill: TextCursorInputIcon,
  select: ListIcon,
  check: SquareCheckIcon,
  key: KeyboardIcon,
  drag: MoveIcon
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })

/**
 * One capture in full, on the page the list tabs share (DetailHeader, DetailBody). A comment reads
 * Description, Attachments; a recording reads video, Steps (each with its own fold of locators),
 * then the page's errors; a screenshot is its picture, with Edit (the editor over this view) and Copy in the header. What only a developer
 * needs waits under "Technical details".
 */
export function CaptureView({
  sessionId,
  chatId,
  artifact,
  attached,
  sent,
  onBack,
  onDelete
}: {
  sessionId: string
  /** The chat whose next message attachments go to, and whose browser opens links. */
  chatId: ChatId
  artifact: Capture
  attached: boolean
  sent: boolean
  /** Set when the list is hidden behind this view (narrow workspace). */
  onBack?: () => void
  onDelete: () => void
}) {
  const [error, setError] = useState('')
  const act = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const facts =
    artifact.kind === 'recording'
      ? [formatDuration(artifact.durationMs), `${artifact.steps.length} step${artifact.steps.length === 1 ? '' : 's'}`, attachableTime(artifact)]
      : artifact.kind === 'annotation'
        ? [shortUrl(artifact.page.url), attachableTime(artifact)].filter(Boolean)
        : artifact.kind === 'screenshot'
          ? [screenshotExtent(artifact), artifact.browser?.name, attachableTime(artifact)].filter(Boolean)
          : [clipHeading(artifact), shortUrl(artifact.page.url), attachableTime(artifact)].filter(Boolean)
  const errors = artifact.kind === 'recording' ? artifact.issues.length : 0

  // A screenshot reopened in the editor, on the picture it was cut from with its marks still editable.
  const [editing, setEditing] = useState<{ id: string; start: ScreenshotStart } | null>(null)
  const editor = editing?.id === artifact.id ? editing : null
  const edit = async (s: Screenshot) => {
    if (!s.edit) return
    const image = await attachablesClient.image(sessionId, s.id, s.edit.source)
    if (!image) throw new Error('The picture this screenshot was cut from is missing.')
    const { of, cssPerPx, crop, marks } = s.edit
    setEditing({ id: s.id, start: { of, image, cssPerPx, crop: s.scope === 'area' ? crop : null, marks } })
  }

  return (
    <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
      <DetailHeader
        onBack={onBack}
        icon={<CaptureIcon capture={artifact} className="size-4 shrink-0 text-muted-foreground" />}
        title={captureTitle(artifact)}
        badges={errors > 0 && <Badge variant="destructive">{errors} error{errors === 1 ? '' : 's'}</Badge>}
        sent={sent}
        facts={facts.join(' · ')}
        actions={
          artifact.kind === 'screenshot' && (
            <>
              {artifact.edit && (
                <Button variant="outline" size="sm" onClick={() => act(edit(artifact))}>
                  <PencilIcon data-icon="inline-start" />
                  Edit
                </Button>
              )}
              <CopyScreenshotButton sessionId={sessionId} screenshot={artifact} onError={setError} />
            </>
          )
        }
        attached={attached}
        onAttach={() => act(attachablesClient.attach(chatId, artifact.id, !attached))}
        onReveal={() => act(attachablesClient.reveal(sessionId, artifact.id))}
        onDelete={onDelete}
      />
      <DetailBody error={error}>
        {artifact.kind === 'annotation' && <AnnotationDetails sessionId={sessionId} annotation={artifact} />}
        {artifact.kind === 'recording' && <RecordingDetails sessionId={sessionId} recording={artifact} />}
        {artifact.kind === 'screenshot' && <ScreenshotDetails key={artifact.id} sessionId={sessionId} screenshot={artifact} />}
        {artifact.kind === 'clip' && <ClipDetails key={artifact.id} sessionId={sessionId} clip={artifact} />}
      </DetailBody>
      {editor && (
        <ScreenshotEditor
          key={editor.id}
          className="absolute inset-0 z-10"
          start={editor.start}
          keepsSource
          saveLabel={sent ? 'Save as new' : 'Save'}
          notice={
            error && (
              <div role="alert" className="flex h-8 shrink-0 items-center gap-2 border-b bg-destructive/10 px-3 text-xs text-destructive">
                <CircleAlertIcon className="size-3.5 shrink-0" />
                <span className="truncate">{error}</span>
              </div>
            )
          }
          onSave={async (shot) => {
            await capturesClient.updateScreenshot(chatId, editor.id, shot)
            setEditing(null)
          }}
          onCancel={() => {
            setEditing(null)
            setError('')
          }}
          onError={setError}
        />
      )}
    </div>
  )
}

// ---- recordings -------------------------------------------------------------

function RecordingDetails({ sessionId, recording }: { sessionId: string; recording: Recording }) {
  const { steps, issues } = recording
  const video = useRef<HTMLVideoElement>(null)
  const [playhead, setPlayhead] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [lightbox, setLightbox] = useState<number | null>(null)
  const playable = !!recording.video && !failed

  const frames: Array<LightboxImage & { step: number }> = []
  steps.forEach((s, i) => {
    if (s.frame) frames.push({ file: s.frame, title: `Step ${i + 1}: ${s.text}`, description: `${formatDuration(s.at)} · ${s.url}`, step: i })
  })
  const showFrame = (step: number) => {
    const index = frames.findIndex((f) => f.step === step)
    if (index >= 0) setLightbox(index)
  }
  const seek = (ms: number) => {
    const v = video.current
    if (!v) return
    v.currentTime = ms / 1000
    setPlayhead(ms)
  }
  // The step the video is at: the last one that happened before the playhead.
  const currentStep = playhead === null ? -1 : steps.findLastIndex((s) => s.at <= playhead)

  return (
    <>
      {playable ? (
        <video
          ref={video}
          controls
          preload="metadata"
          src={artifactFileUrl(sessionId, recording.id, recording.video!)}
          onTimeUpdate={(e) => setPlayhead(e.currentTarget.currentTime * 1000)}
          onError={() => setFailed(true)}
          className="max-h-120 w-full rounded-lg border bg-muted"
        />
      ) : (
        <Empty variant="outline">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <VideoOffIcon />
            </EmptyMedia>
            <EmptyTitle>{recording.video ? 'The video could not be played' : 'No video'}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}

      {steps.length > 0 && (
        <DetailSection title="Steps" count={steps.length}>
          <ol className="flex flex-col gap-0.5">
            {steps.map((step, i) => (
              <StepRow
                key={i}
                sessionId={sessionId}
                recordingId={recording.id}
                step={step}
                index={i}
                // The page is only named when the step left the one before it.
                showUrl={step.kind !== 'navigate' && step.url !== (i ? steps[i - 1].url : recording.startUrl)}
                current={i === currentStep}
                onSeek={playable ? () => seek(step.at) : step.frame ? () => showFrame(i) : undefined}
                onShowFrame={() => showFrame(i)}
              />
            ))}
          </ol>
        </DetailSection>
      )}

      {/* Not folded: an error in the page is what a tester came to find. */}
      {issues.length > 0 && (
        <DetailSection title="Errors in the page" count={issues.length}>
          <ul className="flex flex-col gap-0.5">
            {issues.map((issue, i) => (
              <li key={i}>
                <button
                  type="button"
                  disabled={!playable}
                  className="flex w-full cursor-default items-start gap-2 rounded-md p-1.5 text-left text-xs outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:hover:bg-transparent"
                  onClick={() => seek(issue.at)}
                >
                  <span className="w-8 shrink-0 text-muted-foreground tabular-nums">{formatDuration(issue.at)}</span>
                  <span className="min-w-0 flex-1 font-mono wrap-break-word text-destructive">{issue.text}</span>
                  <span className="shrink-0 text-muted-foreground">{issue.kind}</span>
                </button>
              </li>
            ))}
          </ul>
        </DetailSection>
      )}

      <TechnicalDetails>
        <DetailFacts
          rows={[
            ['Browser', recording.browser?.name],
            ['Start page', <PageLink key="page" url={recording.startUrl} />],
            ['Started', dateTime.format(recording.startedAt)],
            ['Duration', formatDuration(recording.durationMs)],
            ['Video', recording.video]
          ]}
        />
        <CopyField label="Folder" value={recording.dir} />
      </TechnicalDetails>

      <ArtifactLightbox sessionId={sessionId} artifactId={recording.id} images={frames} index={lightbox} onIndexChange={setLightbox} />
    </>
  )
}

/**
 * A step of the timeline: when, what kind, what happened, and the screenshot taken after it. The
 * row seeks the video. A step on an element unfolds how to find it again (locator, selector, …).
 */
function StepRow({
  sessionId,
  recordingId,
  step,
  index,
  showUrl,
  current,
  onSeek,
  onShowFrame
}: {
  sessionId: string
  recordingId: string
  step: RecordingStep
  index: number
  showUrl: boolean
  /** The video is at this step. */
  current: boolean
  onSeek?: () => void
  onShowFrame: () => void
}) {
  const frame = useArtifactImage(sessionId, recordingId, step.frame)
  const [open, setOpen] = useState(false)
  const Icon = STEP_ICONS[step.kind] ?? MousePointerClickIcon
  const { target } = step
  return (
    <li className={cn('flex flex-col rounded-md pr-1 pl-1.5 hover:bg-muted/50', current && 'bg-muted hover:bg-muted')}>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={!onSeek}
          aria-current={current ? 'step' : undefined}
          className="flex min-w-0 flex-1 cursor-default items-start gap-2 rounded-sm py-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={onSeek}
        >
          <span className="w-8 shrink-0 text-muted-foreground tabular-nums">{formatDuration(step.at)}</span>
          <Icon className={cn('mt-px size-3.5 shrink-0 text-muted-foreground', current && 'text-foreground')} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className={cn('wrap-break-word', current && 'font-medium')}>{step.text}</span>
            {showUrl && step.url && <span className="truncate text-muted-foreground">{shortUrl(step.url)}</span>}
          </span>
        </button>
        {step.frame && (
          <button
            type="button"
            aria-label={`Screenshot after step ${index + 1}`}
            className="my-1 w-16 shrink-0 overflow-hidden rounded-sm border outline-none hover:ring-2 hover:ring-ring/40 focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={onShowFrame}
          >
            {frame ? (
              <img src={frame} alt="" className="aspect-video w-full object-cover object-top" />
            ) : (
              <Skeleton className="aspect-video w-full rounded-none" />
            )}
          </button>
        )}
        {/* Steps without an element (navigations, older recordings) keep the column so the screenshots line up. */}
        {target ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Technical details of step ${index + 1}`}
            className="flex size-6 shrink-0 cursor-default items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={() => setOpen(!open)}
          >
            <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
          </button>
        ) : (
          <span className="size-6 shrink-0" aria-hidden />
        )}
      </div>
      {target && open && (
        <dl className="flex flex-col pb-1.5 pl-17 text-xs">
          <StepDetail label="Locator" value={`page.${target.locator}`} />
          <StepDetail label="Selector" value={target.selector} />
          {target.testId && <StepDetail label="Test id" value={target.testId} />}
          {target.frameUrl && <StepDetail label="Iframe" value={target.frameUrl} />}
          {step.url && <StepDetail label="Page" value={step.url} />}
        </dl>
      )}
    </li>
  )
}

/** One way to find a step's element again, as a line of code with a copy button. */
function StepDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <dt className="w-14 shrink-0 py-1 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 py-1 font-mono break-all">{value}</dd>
      <CodeBlockCopyButton value={value} aria-label={`Copy the ${label.toLowerCase()}`} />
    </div>
  )
}

// ---- element comments -------------------------------------------------------

/** Component names worth showing: production builds minify them to a letter or two. */
const readable = (name: string) => name.length > 2

function AnnotationDetails({ sessionId, annotation }: { sessionId: string; annotation: Annotation }) {
  const { page, element } = annotation
  const screenshot = useArtifactImage(sessionId, annotation.id, annotation.screenshot)
  const [lightbox, setLightbox] = useState<number | null>(null)
  const v = page.viewport
  const r = element.rect
  // Outermost component first, like a breadcrumb.
  const components = (element.components ?? []).filter(readable).reverse()

  return (
    <>
      <DetailSection title="Description">
        <p className="px-1.5 text-sm wrap-break-word whitespace-pre-wrap">{annotation.feedback}</p>
      </DetailSection>

      {annotation.screenshot && (
        <DetailSection title="Attachments">
          <div className="flex px-1.5">
            <button
              type="button"
              aria-label="View the screenshot full size"
              className="group/shot relative max-w-full overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => setLightbox(0)}
            >
              {screenshot ? (
                <img src={screenshot} alt={`The page with ${element.description} outlined`} className="max-h-80 max-w-full object-contain" />
              ) : screenshot === undefined ? (
                <Skeleton className="h-44 w-72 max-w-full rounded-none" />
              ) : (
                <span className="flex h-44 w-72 max-w-full items-center justify-center text-xs text-muted-foreground">The screenshot is missing</span>
              )}
              <span className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-md border bg-background/90 text-muted-foreground opacity-0 group-hover/shot:opacity-100 group-focus-visible/shot:opacity-100">
                <Maximize2Icon className="size-3.5" />
              </span>
            </button>
          </div>
        </DetailSection>
      )}

      <TechnicalDetails>
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="min-w-0 font-medium wrap-break-word">{element.description}</span>
            <Badge variant="outline">
              <span className="font-mono">&lt;{element.tag}&gt;</span>
            </Badge>
            {element.frameUrl && <Badge variant="secondary">iframe</Badge>}
          </div>
          {components.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {components.map((c, i) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <ChevronRightIcon className="size-3" />}
                  <span className={cn('font-mono', i === components.length - 1 && 'text-foreground')}>{c}</span>
                </span>
              ))}
            </div>
          )}
        </div>
        <CopyField label="Playwright locator" value={`page.${element.locator}`} />
        <CopyField label="CSS selector" value={element.selector} />
        {element.source && <CopyField label="Source" value={element.source} />}
        <DetailFacts
          rows={[
            ['Browser', annotation.browser?.name],
            ['Page', <PageLink key="page" url={page.url} />],
            ['Title', page.title],
            ['Viewport', `${v.width}×${v.height}${v.preset !== 'fit' ? ` (${v.preset})` : ''} · ${v.dpr}x · scrolled to ${page.scroll.x},${page.scroll.y}`],
            ['Element box', `${r.width}×${r.height} at ${r.x},${r.y}`],
            ['Iframe', element.frameUrl && <span className="break-all">{element.frameUrl}</span>]
          ]}
        />
        <CodeBlock size="sm">
          <CodeBlockActions>
            <CodeBlockCopyButton value={element.html} />
          </CodeBlockActions>
          <CodeBlockContent wrap className="max-h-64">
            {element.html}
          </CodeBlockContent>
        </CodeBlock>
      </TechnicalDetails>

      {annotation.screenshot && (
        <ArtifactLightbox
          sessionId={sessionId}
          artifactId={annotation.id}
          images={[{ file: annotation.screenshot, title: captureTitle(annotation), description: page.url }]}
          index={lightbox}
          onIndexChange={setLightbox}
        />
      )}
    </>
  )
}

// ---- screenshots ------------------------------------------------------------

/** Puts the screenshot on the clipboard, then says so for a moment. */
function CopyScreenshotButton({ sessionId, screenshot, onError }: { sessionId: string; screenshot: Screenshot; onError: (error: string) => void }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = async () => {
    onError('')
    try {
      const url = await attachablesClient.image(sessionId, screenshot.id, screenshot.image)
      if (!url) throw new Error('The screenshot is missing.')
      await systemClient.copyImage(dataUrlBytes(url))
      setCopied(true)
    } catch (err) {
      onError(errorMessage(err))
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={() => void copy()}>
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  )
}

function ScreenshotDetails({ sessionId, screenshot }: { sessionId: string; screenshot: Screenshot }) {
  const { page, rect: r, marks, size } = screenshot
  const v = page?.viewport
  const [lightbox, setLightbox] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const count = (n: number | undefined, one: string, many = `${one}s`) => !!n && `${n} ${n === 1 ? one : many}`
  const drawn = [
    count(marks.boxes, 'box', 'boxes'),
    count(marks.arrows, 'arrow'),
    count(marks.pens, 'drawing'),
    count(marks.numbers, 'number'),
    count(marks.highlights, 'highlight'),
    count(marks.texts?.length, 'note'),
    count(marks.blurs, 'blurred area')
  ].filter(Boolean)

  return (
    <>
      <div className="flex px-1.5">
        {failed ? (
          <span className="flex h-44 w-72 max-w-full items-center justify-center rounded-lg border bg-muted text-xs text-muted-foreground">
            The screenshot is missing
          </span>
        ) : (
          <button
            type="button"
            aria-label="View the screenshot full size"
            className="group/shot relative max-w-full overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            onClick={() => setLightbox(0)}
          >
            <img
              src={artifactFileUrl(sessionId, screenshot.id, screenshot.image)}
              alt={captureTitle(screenshot)}
              className="max-h-160 max-w-full object-contain object-top"
              onError={() => setFailed(true)}
            />
            <span className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-md border bg-background/90 text-muted-foreground opacity-0 group-hover/shot:opacity-100 group-focus-visible/shot:opacity-100">
              <Maximize2Icon className="size-3.5" />
            </span>
          </button>
        )}
      </div>

      <TechnicalDetails>
        <DetailFacts
          rows={[
            ['Browser', screenshot.browser?.name],
            ['Page', page && <PageLink key="page" url={page.url} />],
            ['Title', page?.title],
            ['File', screenshot.name],
            ['Shows', screenshot.scope === 'area' ? `${screenshotExtent(screenshot)} at ${r.x},${r.y}` : screenshotExtent(screenshot)],
            ['Viewport', page && v && `${v.width}×${v.height}${v.preset !== 'fit' ? ` (${v.preset})` : ''} · ${v.dpr}x · scrolled to ${page.scroll.x},${page.scroll.y}`],
            ['Image', `${size.width}×${size.height} px`],
            ['Marked up', drawn.join(', ')]
          ]}
        />
      </TechnicalDetails>

      <ArtifactLightbox
        sessionId={sessionId}
        artifactId={screenshot.id}
        images={[{ file: screenshot.image, title: captureTitle(screenshot), description: page?.url ?? screenshot.name ?? '' }]}
        index={lightbox}
        onIndexChange={setLightbox}
      />
    </>
  )
}
