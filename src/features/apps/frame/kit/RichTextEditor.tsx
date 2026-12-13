import { createElement, lazy, Suspense, useEffect, useState } from 'react'
import type { RichTextEditorProps } from '@renshi/app-sdk'
import { Skeleton } from '@renshi/design/components/skeleton'
import { ignore } from '@/lib/report'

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

const Waiting = () => createElement(Skeleton, { className: 'h-16 w-full' })

/**
 * `@renshi/ui`'s RichTextEditor (SDK 1.2): Renshi's Notes editor (`@/editor` `NoteEditor`, compact) on an app's HTML or
 * Markdown. The pictures of `value` are fetched first (`imageSrc` may ask the app's server), so the editor never draws
 * one it cannot show; a picture pasted later loads from its address.
 */
export function RichTextEditor(props: RichTextEditorProps) {
  const { value, format, imageSrc } = props
  const [shown, setShown] = useState<Map<string, string> | undefined>(() => (imageSrc ? undefined : new Map()))
  useEffect(() => {
    if (!imageSrc) return
    let live = true
    const sources = [...new Set(picturesOf(value, format))]
    // allSettled never rejects: a picture that could not be fetched loads from its address.
    void Promise.allSettled(sources.map(async (src) => [src, await imageSrc(src)] as const))
      .then((all) => {
        if (live) setShown(new Map(all.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))))
      })
      .catch(ignore)
    return () => {
      live = false
    }
    // The text it starts from, read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (!shown) return createElement(Waiting)
  return createElement(Suspense, { fallback: createElement(Waiting) }, createElement(Body, { ...props, imageSrc: (src: string) => shown.get(src) ?? src }))
}
