# Agent artifacts

The Artifacts tab (⌘⇧A): what the session's agents write for the user to read, edit and comment, in
`<session files folder>/artifacts/` (`sessionArtifactsDir`; the `draft-test-cases` skill points at the folder its
briefing names, since skills are shared by the sessions of a folder). A top-level `.md` is a **document**, any other
top-level file a **file**, titled by its name, a top-level folder a **folder artifact** (any files, any depth). The
tab's UI: `renderer/CLAUDE.md`.

Left out of the list (`main/top-level.ts`): hidden files, what the OS, an editor or a save in progress leaves
(`Thumbs.db`, `~$…`, `.tmp`, `.swp`, `.part`), and a picture, video or sound that a document beside it shows, for as long as
it does.

## Behaviour

- The store watches the folder (`fs.watch` recursive + a rescan at each turn end) from when the session is first shown
  or a message goes out, a turn ends or the agent creates one (`SessionManager.activate`, `beforeSend`, `turnEnded`,
  `create_artifact`; never at launch), skipping `node_modules` and `.git`,
  which never count or get versions; a watch event rescans only the entries it names (`changedEntries`). It keeps
  `AgentArtifact` records and `ArtifactComment`s in the session file. It marks an artifact `writing` until 2 s without agent writes (its
  files are read-only meanwhile). Deleted on disk = forgotten with its comments and versions, unless the whole folder
  was missing at the start (kept until it is back) or it holds unsaved text.
- Renaming the artifact only sets its title (`customTitle`). A file or sub-folder inside a folder is renamed on disk
  (`renameEntry`; `entryNameError`, refused while `writing` and onto a name whose comments, versions or unsaved copy are still kept): its comments, versions, unsaved copy and unsent chips
  follow, and the session's chats then are told with their next message (the slice's `note`).
- Text files (UTF-8, up to 1 MB) are versioned in `artifact-history/<id>/` of the files folder: each settled agent
  write and user save; the user's saves within 5 min merge; 50 kept. A start reads documents only: what a save
  replaces is always versioned first. It prunes the versions of files gone from a folder artifact.
- `writeText` takes the mtime the editor read: if the agent wrote or deleted the file since, it is left alone, the
  user's text becomes a "Your unsaved edits" version and `conflict` is returned. 0 writes a deleted file again.
- Unsaved text of the user's is never dropped with a file: an artifact deleted or renamed on disk stays in the list
  (`gone`, "(deleted)") while it has a copy of unsaved edits (`keepUnsaved`, as Files': `unsavedDir`) or a "Your unsaved
  edits" version, until the user closes or deletes it; a file of a folder keeps its versions and its row (`entries`).
  Text for one forgotten a moment ago (`GONE_MS`) brings it back. That version is made whatever the file became (binary, too large).
- `addMedia` (`src/features/files/CLAUDE.md`, Adding media) copies right beside a document at the top, in `media/` beside a
  folder's. What the user adds is never the agent's work: `adding` covers it until its mtime is recorded, so no `writing`
  and no `artifact_created`. At the top it stays off the list while the app runs (`addedMedia`), shown or not, unless the
  agent writes over it; at the next start the rule above applies.
- `restore` keeps what was there as its own version, never merged into the user's last one.
- What the agent writes is read by patterns in main (`top-level.ts`): none may look to the end of the text from each
  start, and only a file's first part is read.
- What comments have in common with a project file's (types, states, replies, the agent's text, the card of a sent
  message) is in `src/features/files/CLAUDE.md`.
- Comments are anchored to a passage (quote + prefix/suffix, re-found by the page's `resolveTextAnchor`), one or several
  lines of a text file, or a whole file; the page reports `outdated` and where edits moved them. A short quote only counts where at least 8 characters of
  its old surroundings still match, so a comment whose text was deleted is detached, never moved to the same words
  elsewhere; from 24 characters a quote is found anywhere.
- A comment goes `open` (not sent) → `sent` → `resolved`, by the user only: the agent replies (there is no resolve
  tool), the user reviews and resolves. Replies form a thread; a user reply reopens it.
- Saving a comment attaches an `ArtifactRef` (kind `artifact-ref`, one per artifact and message, swept if taken off
  unsent) to the next message of the chat on screen, or of the one picked in the draft's Comment menu, or a new chat's;
  that chat is then shown, the caret in its composer. The comment belongs to the artifact, not to that chat: on send
  the slice's `beforeSend` puts the open comments in the ref and marks them sent, and `artifactRefPrompt` lists them
  with their ids. A chip from `addComment` only goes to a chat of the same session.
- A file or sub-folder of a folder artifact attaches on its own (`ArtifactRef.file`, dragged as
  `AGENT_ARTIFACT_PART_DRAG_TYPE` `{ id, file }`), like an `UploadRef`: it keeps the file's name and takes no comments.

## Seams

- `shared/`: the types, the kind `artifactRefSharedKind` / `isArtifactRef`, and the IPC contract
  `agentArtifactsContract` (`window.api.agentArtifacts`). Its events: `changed` (reduced by the renderer's session
  store) and `show` (check_app showing an app being built; SessionView, `AppPreview` and `AppHost` listen).
- `main/SessionAgentArtifacts`: one per `Session` (`session.agentArtifacts`), a session slice whose hooks run first
  (`beforeSend` fills the chips going out, `turnEnded` rescans and settles, `dispose`). The session provides
  `AgentArtifactsHost`: the session file's own `{ agentArtifacts, comments }` object (the store replaces those arrays on
  a deletion), its folders, the core ledger seen through `artifact-ref`, the contract's emitter, `save` and telemetry.
  `store` is the `AgentArtifactStore` (its own host, no Electron); `store.threads` its comments once they exist (`CommentThreads`).
- Core reaches the slice for apps: `store.folderOf` (the `renshi-artifact://agent/…` protocol), `importFolder` (Edit with
  the agent), `show`, and `store.rescan` / `byPath` (check_app and the other app tools, still in `mcp.ts`).
- `main/registerCreateArtifactTool` (`create_artifact`) and `registerAgentArtifactTools` (`set_artifact_title`,
  `list_artifact_comments`, `reply_to_comment`) on the `qa` server, for every chat with a profile:
  two rows of the gating table in `mcp.ts`, around the core app tools, so the tool order stays create_artifact,
  check_app, edit_app, app_sql, call_app_api, then this feature's three. The two comment tools also list and answer the
  comments on project files, which the table passes as `OtherComments`; a relative `path` may match both.
- `main/agentArtifactsHandlers`: main's side of the contract, registered by `main/index.ts`. `main/` agent text:
  `agentArtifactsSection` (the briefing's "# Artifacts you write", placed by `sessions/briefing.ts` for every chat
  with a profile) and `artifactRefPrompt`.
- `renderer/`: `artifactsTab` (the tab's `WorkspaceTabEntry`, with `ArtifactsTabContext`), `artifactRefRendererKind`,
  `agentArtifactsClient`. The list-tab shell it shares with Uploads is core: `@/workspace/list-tab`.

## Still outside this folder

- `DRAFT_TEST_CASES_SKILL`, `canDraftTestCases` and `skillCommand` (the skills feature's renderer, also used by the
  palette and "Create app"); the tab's id, label and slot (`shared/core/workspace-tabs.ts`) and
  `SHORTCUTS.showArtifacts`; the drag types (`lib/artifacts.ts`) and the composer's wiring (`Chat.tsx`,
  `ArtifactPicker`, @ mentions); the app tools (`check_app`, `edit_app`, `app_sql`, `call_app_api`) until apps moves.
- Feature and apps import nothing of each other through src/shared: `ArtifactsPanel` names `AppListing` through
  `ShareAppDialog`'s props, and the workspace computes `draftCommand` and `artifactsDir` (shared/profiles,
  shared/skills and shared/core/session-files reach features/apps).
