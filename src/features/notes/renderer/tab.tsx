import type { WorkspaceTabContext, WorkspaceTabEntry, WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { NotesPanel } from './NotesPanel'

const NotesTab = ({ ctx }: WorkspaceTabPanelProps) => <NotesPanel key={ctx.data.meta.id} sessionId={ctx.data.meta.id} />

/** The Notes tab of the session workspace (⌘⇧N): always there. */
export const notesTab: WorkspaceTabEntry<WorkspaceTabContext, 'notes'> = { id: 'notes', column: true, Panel: NotesTab }
