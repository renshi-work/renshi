/** Share's new repository while GitHub is not ready: one line in the dialog's own colour (nothing failed yet). */
export function GithubNotReady({ line }: { line: string }) {
  return <p className="wrap-anywhere">{line}</p>
}
