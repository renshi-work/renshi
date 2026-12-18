import { lazy, Suspense, useEffect, useState } from 'react'
import type { RichTextEditorProps } from '@renshi/app-sdk'
import { Skeleton } from '@renshi/design/components/skeleton'
import { ignore } from '@/lib/report'
import { PictureSources } from './picture-sources'

/** The editor and TipTap, loaded the first time an app shows one. */
const Body = lazy(() => import('./rich-text-body'))

/** `![alt](src "title")` in Markdown. */
const MARKDOWN_PICTURE = /!\[[^\]]*\]\((\S+?)(?:\s+"[^"]*")?\)/g

/** The addresses of the text's pictures, as written. */
function picturesOf(value: string, format: RichTextEditorProps['format']): string[] {
  if (format === 'markdown') return [...value.matchAll(MARKDOWN_PICTURE)].map((m) => m[1])
  const doc = new DOMParser().parseFromString(value, 'text/html')
  return [...doc.querySelectorAll('img[src]')].map((img) => img.getAttribute('src') ?? '')
}

const Waiting = () => <Skeleton className="h-16 w-full" />

/**
 * `@renshi/ui`'s RichTextEditor (SDK 1.2): Renshi's Notes editor (`@/editor` `NoteEditor`, compact) on an app's HTML or
 * Markdown. The pictures of `value` are asked of `imageSrc` first (it may ask the app's server), so the editor never
 * draws one it cannot show; one that appears later (SDK 1.6: added through `pictures`, inserted) is asked then, a
 * placeholder in its place meanwhile (`PictureSources`).
 */
export function RichTextEditor(props: RichTextEditorProps) {
  const { value, format, imageSrc } = props
  const [sources] = useState(() => new PictureSources(imageSrc))
  // Given or not is read once; the latest one given is asked.
  useEffect(() => {
    if (imageSrc) sources.follow(imageSrc)
  })
  const [ready, setReady] = useState(!imageSrc)
  useEffect(() => {
    if (!imageSrc) return
    let live = true
    // `ask` never rejects: a picture that could not be fetched loads from its address.
    void Promise.all([...new Set(picturesOf(value, format))].map(sources.ask))
      .then(() => live && setReady(true))
      .catch(ignore)
    return () => {
      live = false
    }
    // The text it starts from, read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (!ready) return <Waiting />
  return (
    <Suspense fallback={<Waiting />}>
      <Body {...props} sources={sources} />
    </Suspense>
  )
}
