import { basename, dirname, sep } from 'node:path'

/** The folders of a session's copies of unsaved edits (Files, Artifacts). */
const UNSAVED = ['unsaved', 'unsaved-artifacts']

/** What a data file is, in the launch dialog and the crash reports (never its path: a chat's file is named by its id). */
export function dataFileKind(file: string): string {
  const name = basename(file)
  if (file.includes(`${sep}sessions${sep}`) && file.includes(`${sep}chats${sep}`)) return "a chat's conversation"
  if (basename(dirname(file)) === 'sessions') return 'a session'
  // Named by a hash of the project file's path, which would say whether someone has a given file.
  if (UNSAVED.includes(basename(dirname(file)))) return 'unsaved edits'
  const known: Record<string, string> = {
    'settings.json': 'settings',
    'projects.json': 'projects',
    'agent-secrets.json': "agents' keys",
    'app-secrets.json': "apps' keys",
    'tracing-secrets.json': "tracing tools' keys",
    'notifications.json': 'notifications',
    'routines.json': 'routines'
  }
  return known[name] ?? name
}
