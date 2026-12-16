import { useMemo, type ReactNode } from 'react'
import { HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { CodeBlock, CodeBlockActions, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle } from '@renshi/design/components/code-block'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'
import { toolPayload, type PayloadField } from '@/chat/transcript/transcript'
import { cn } from '@/lib/utils'

/** Text in its language, one block per line so long lines wrap under their own start. */
function Highlighted({ text, language }: { text: string; language: string }) {
  const lines = useHighlightedCode(text, text.length > HIGHLIGHT_LIMIT ? 'text' : language)
  return lines.map((line, i) => (
    <span key={i} className="block min-h-lh">
      {line}
    </span>
  ))
}

function Field({ field }: { field: PayloadField }) {
  if (field.kind === 'inline') {
    return (
      <>
        <dt className="text-muted-foreground">{field.key}</dt>
        <dd className={cn('min-w-0', field.json && 'text-muted-foreground')}>{field.text}</dd>
      </>
    )
  }
  return (
    <>
      <dt className="col-span-2 text-muted-foreground">{field.key}</dt>
      <dd className="col-span-2 min-w-0 rounded-md bg-muted/50 px-2 py-1.5">
        <Highlighted text={field.text} language={field.language} />
      </dd>
    </>
  )
}

/**
 * A call's input or output, readable: an object's fields one per row (strings as written, nested values and JSON
 * strings pretty-printed and highlighted), other JSON pretty-printed, text as it is. Copy gives the raw value.
 * `children` go under it (the images of an output, whose value may be empty).
 */
export function ToolPayloadBlock({ title, value, error, children }: { title: string; value: unknown; error?: boolean; children?: ReactNode }) {
  const payload = useMemo(() => toolPayload(value), [value])
  const raw = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  return (
    <CodeBlock size="sm" variant={error ? 'destructive' : 'default'} className="bg-card">
      <CodeBlockHeader data-quote-skip>
        <CodeBlockTitle className="text-muted-foreground">{title}</CodeBlockTitle>
      </CodeBlockHeader>
      {raw && (
        <CodeBlockActions>
          <CodeBlockCopyButton value={raw} />
        </CodeBlockActions>
      )}
      {(raw || !children) && (
        <div className="max-h-80 min-h-0 scroll-fade-y scrollbar-thin overflow-y-auto px-2.5 pt-1.5 pb-2.5 font-mono leading-relaxed wrap-break-word whitespace-pre-wrap">
          {payload.kind === 'fields' ? (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
              {payload.fields.map((field) => (
                <Field key={field.key} field={field} />
              ))}
            </dl>
          ) : (
            <Highlighted text={payload.text} language={payload.language} />
          )}
        </div>
      )}
      {children && <div className={cn('px-2.5 pb-2.5', !raw && 'pt-1.5')}>{children}</div>}
    </CodeBlock>
  )
}
