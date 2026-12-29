import { CHAT_ARROWS, SHORTCUTS } from '../../../shared/core/shortcuts'
import { AppKeysSettings } from '../../../features/apps/renderer'
import { useFeedbackAvailable } from '../../../features/feedback/renderer'
import { FieldLegend, FieldSet } from '@renshi/design/components/field'
import { Kbd, KbdGroup } from '@renshi/design/components/kbd'
import { SettingsPage } from '@/settings/SettingsPage'
import { useSettings } from '@/hooks/use-settings'
import { isMac } from '@/lib/platform'
import { shortcutLabel } from '@/lib/shortcuts'

interface Row {
  label: string
  /** Each in the "mod+shift+k" form: alternatives, or with `range` the first and last of a run. */
  keys: string[]
  range?: true
}

export function ShortcutsSettings() {
  const { sendWith } = useSettings()
  // Report a bug only in a build that can send it (its Help menu item holds the keys).
  const feedback = useFeedbackAvailable()
  const groups: Array<{ title: string; rows: Row[] }> = [
    {
      title: 'General',
      rows: [SHORTCUTS.newSession, SHORTCUTS.addProject, SHORTCUTS.cloneRepo, SHORTCUTS.palette, SHORTCUTS.settings, SHORTCUTS.exportReport, ...(feedback ? [SHORTCUTS.reportBug] : [])].map((s) => ({
        label: s.label,
        keys: [s.keys]
      }))
    },
    {
      title: 'Sessions',
      rows: [
        { label: SHORTCUTS.searchSessions.label, keys: [SHORTCUTS.searchSessions.keys] },
        { label: SHORTCUTS.previousSession.label, keys: [SHORTCUTS.previousSession.keys] },
        { label: SHORTCUTS.nextSession.label, keys: [SHORTCUTS.nextSession.keys] },
        { label: 'Go to session 1–9', keys: ['mod+1', 'mod+9'], range: true },
        { label: SHORTCUTS.stopAgent.label, keys: [SHORTCUTS.stopAgent.keys] },
        { label: SHORTCUTS.openIn.label, keys: [SHORTCUTS.openIn.keys] }
      ]
    },
    {
      title: 'Chat',
      rows: [
        { label: 'Send message', keys: [sendWith === 'enter' ? 'enter' : 'mod+enter'] },
        { label: 'New line', keys: [sendWith === 'enter' ? 'shift+enter' : 'enter'] },
        { label: SHORTCUTS.newChat.label, keys: [SHORTCUTS.newChat.keys] },
        { label: SHORTCUTS.closeChat.label, keys: [SHORTCUTS.closeChat.keys] },
        { label: SHORTCUTS.nextChat.label, keys: [SHORTCUTS.nextChat.keys, ...(isMac ? [CHAT_ARROWS.next.keys] : [])] },
        { label: SHORTCUTS.previousChat.label, keys: [SHORTCUTS.previousChat.keys, ...(isMac ? [CHAT_ARROWS.previous.keys] : [])] },
        { label: SHORTCUTS.goToTurn.label, keys: [SHORTCUTS.goToTurn.keys] },
        { label: SHORTCUTS.previousTurn.label, keys: [SHORTCUTS.previousTurn.keys] },
        { label: SHORTCUTS.nextTurn.label, keys: [SHORTCUTS.nextTurn.keys] },
        { label: SHORTCUTS.dictate.label, keys: [SHORTCUTS.dictate.keys] }
      ]
    },
    {
      title: 'Browser',
      rows: [
        SHORTCUTS.showBrowser,
        SHORTCUTS.newBrowserTab,
        SHORTCUTS.closeBrowserTab,
        SHORTCUTS.nextBrowserTab,
        SHORTCUTS.previousBrowserTab,
        SHORTCUTS.focusAddress,
        SHORTCUTS.browserHistory,
        SHORTCUTS.bookmarkPage,
        SHORTCUTS.toggleBookmarksBar,
        SHORTCUTS.printPage,
        SHORTCUTS.commentElement,
        SHORTCUTS.takeScreenshot,
        SHORTCUTS.toggleRecording,
        SHORTCUTS.addSelectionToChat,
        SHORTCUTS.browserFullScreen,
        SHORTCUTS.toggleDevtools
      ].map((s) => ({ label: s.label, keys: [s.keys] }))
    },
    { title: 'Files', rows: [{ label: SHORTCUTS.saveFile.label, keys: [SHORTCUTS.saveFile.keys] }] },
    {
      // In the browser on screen, an artifact's page or file, Notes; Settings' search.
      title: 'Find',
      rows: [
        { label: SHORTCUTS.find.label, keys: [SHORTCUTS.find.keys] },
        { label: SHORTCUTS.findReplace.label, keys: [SHORTCUTS.findReplace.keys] },
        { label: SHORTCUTS.findNext.label, keys: [SHORTCUTS.findNext.keys] },
        { label: SHORTCUTS.findPrevious.label, keys: [SHORTCUTS.findPrevious.keys] },
        ...(isMac ? [{ label: SHORTCUTS.findUseSelection.label, keys: [SHORTCUTS.findUseSelection.keys] }] : [])
      ]
    },
    {
      title: 'View',
      rows: [
        { label: SHORTCUTS.toggleSidebar.label, keys: [SHORTCUTS.toggleSidebar.keys] },
        // The page's own zoom while focus is in a browser, the app's elsewhere.
        { label: 'Zoom in', keys: ['mod+='] },
        { label: 'Zoom out', keys: ['mod+-'] },
        { label: 'Actual size', keys: ['mod+0'] }
      ]
    },
    {
      title: 'Workspace',
      rows: [
        SHORTCUTS.showChanges,
        SHORTCUTS.showFiles,
        SHORTCUTS.showArtifacts,
        SHORTCUTS.toggleListLayout,
        SHORTCUTS.showCaptures,
        SHORTCUTS.showDownloads,
        SHORTCUTS.showUploads,
        SHORTCUTS.showNotes,
        SHORTCUTS.showContext,
        SHORTCUTS.toggleTerminal,
        SHORTCUTS.run
      ].map((s) => ({ label: s.label, keys: [s.keys] }))
    },
    {
      title: 'Settings',
      rows: [
        { label: 'Search settings', keys: ['mod+f'] },
        { label: 'Close settings', keys: ['esc'] }
      ]
    }
  ]

  return (
    <SettingsPage
      title="Keyboard shortcuts"
      description="App shortcuts work even while the test browser has focus. The send key can be changed in General."
    >
      {groups.map((group) => (
        <FieldSet key={group.title} id={group.title === 'General' ? 'setting-shortcuts' : undefined} className="gap-1 py-5">
          <FieldLegend variant="label">{group.title}</FieldLegend>
          {group.rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-4 py-1.5 text-sm">
              <span>{row.label}</span>
              <KbdGroup>
                {row.keys.map((k, i) => (
                  <span key={k} className="flex items-center gap-1">
                    {row.range && i > 0 && <span className="text-xs text-muted-foreground">to</span>}
                    <Kbd>{k === 'esc' ? 'Esc' : shortcutLabel(k)}</Kbd>
                  </span>
                ))}
              </KbdGroup>
            </div>
          ))}
        </FieldSet>
      ))}
      {/* Each app's, as its pages declared them (useCommands): only on its pages. */}
      <AppKeysSettings />
    </SettingsPage>
  )
}
