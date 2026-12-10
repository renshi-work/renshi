import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** The Renshi sessions linked to an issue. Their title and status are Renshi's, read live (useSessions). */
export const issueSessions = sqliteTable(
  'issue_sessions',
  {
    /** Linear's id of the issue, which stays when it moves to another team (its key changes). */
    issueId: text('issue_id').notNull(),
    sessionId: text('session_id').notNull(),
    linkedAt: integer('linked_at', { mode: 'timestamp_ms' }).notNull()
  },
  (t) => [primaryKey({ columns: [t.issueId, t.sessionId] })]
)
