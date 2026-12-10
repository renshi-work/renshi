import { CodeBlockCopyButton } from '@renshi/design/components/code-block'

/** A one-line value worth pasting elsewhere (selector, locator), with a copy button. */
export function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex items-start gap-1 rounded-md border bg-muted/30 py-0.5 pr-0.5 pl-2.5">
        <code className="min-w-0 flex-1 py-1 font-mono text-xs break-all">{value}</code>
        <CodeBlockCopyButton value={value} title={`Copy ${label.toLowerCase()}`} />
      </div>
    </div>
  )
}
