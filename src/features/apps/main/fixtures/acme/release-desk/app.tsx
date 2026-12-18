import { server, useQuery, useSetting } from '@renshi/app'

/** The tests' small app: lives in sessions, with one setting of each kind. */
export default function ReleaseDesk() {
  const branch = useSetting('branch')
  const greeting = useSetting('greeting')
  const drafts = useSetting('drafts')
  const { data: seen } = useQuery(() => server.seen(), [branch, greeting, drafts])
  return (
    <main className="p-4">
      <p>Page: {JSON.stringify({ branch, greeting, drafts })}</p>
      <p>Server: {JSON.stringify(seen)}</p>
    </main>
  )
}
