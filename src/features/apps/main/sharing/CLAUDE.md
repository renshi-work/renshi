# Sharing apps

Apps are shared through any Git repository, one folder per app (or one app = the whole repository). The flows
(listing, updates, sharing, publishing, editing) are `main/marketplace/marketplace.ts`; this folder is the git and
the files under them. The dialogs are in `renderer/sharing/`.

- A published version = an annotated tag `<app>@<version>` whose message is its "What's new". A branch that moved
  without one (pushed by hand) is nobody's update.
- `Settings.appRepositories` = the repositories followed (`userOnly`: their code runs on this computer). A shared app's
  id is `<repository id>/<folder>`.
- `repositories.ts`: one bare copy per repository (userData's `app-repos`, refs under `refs/vqa/`), nothing ever
  checked out; read with `ls-tree` / `cat-file`, written with `fast-import` + `push --atomic` (Azure DevOps has none:
  the branch, then the tag). It only deletes files an app could have published, so whatever else the repository holds
  stays.
- `folders.ts`: an app's folder here. `publishedFiles` / `publishable` = what may go out: never dot files, databases,
  private keys, `node_modules`, links, nor what its .gitignore leaves out (a LICENSE or NOTICE always goes). `sources.ts` (`app-sources.json`): which app
  each folder artifact is and the commit it started from (`base`).
- Install: `downloadApp` stages the latest version apart (`stageDownload`, `~/renshi/apps/.staging/`, same disk as the
  apps so taking it is a rename) and returns a token; the key check builds there and `createInstallation` makes it the
  app's (`promoteDownload`). The dialog drops it when it closes without an installation (`discardDownload`), and
  `recoverApps` sweeps what a quit left at launch.
- Updates: `checkUpdates` (launch, every 4 h, the Marketplace ⋯) only fetches. `updateApp` stages the new version,
  migrates a copy of every installation's database (`prepareMigration`): one that fails leaves everything as it was.
  Then it swaps the files and commits the databases; one not brought up then (a crash, a full disk) is migrated when
  its app next opens (`runnableApp`). A version asking for a new key shows `UpdateAppDialog` first. A version whose
  server code names more powers runs in the higher tier after the click, with no line in the dialog (`server/powers.ts`).
- Editing: "Edit with the agent" (`editAppInSession`, tool `edit_app`) always opens a new session on the latest version,
  its preview on a copy of the installed data (`AppDataLine` says whether the changes work with it). Whoever can push
  edits and publishes; others "Make my own copy" (`copyApp`: installations, data and keys move to the user's own id, no
  more updates), as for an included app. The copy's package.json keeps where it comes from in `basedOn` (app, author,
  and that one's own `basedOn`); `author` is whoever shares the copy.
- A folder artifact that is no app's but holds an installed app the user may change (its package.json's id, else the
  only one of its name: the agent wrote it without edit_app) is taken as that app at its latest commit (`appOfFiles`).
- Publish (`PublishAppDialog`; check_app's `whats_new` fills it): the files that go out are compiled, migrated and
  searched for secrets in a staging folder first; nothing changes here when it fails. check_app asks before a
  migration deletes a published column.
- Changed elsewhere since `base` (`isUpToDate`; "Update app" of an own app too): `behind` → "Include it with the agent"
  (`includePublished`, `merging`). It counts as included once check_app finds no file they changed left as it was here
  (`finishInclude`; the agent passes `merged` when ours is right).
- Share (`ShareAppDialog`): a repository known to hold apps, a new GitHub one (private by default, `gh`), or any
  address; a public one has to be confirmed ("Share publicly"). The app goes out under the name the user sees (its
  installation's on its page). A new repository (`renshi-app-<name>`) is the app itself (`ROOT_APP`, files at its root,
  id `<repository id>/app`), so it is not offered for the next share (`oneApp`); the others get a folder. The user's
  own app moves to its shared id, its old folder to `~/renshi/apps/.archive/`.
  A push (Share, Publish) records that the user publishes to the repository (`canPublish`), so its apps are not "Not
  reviewed by Renshi" (`main/marketplace/facts.ts`); GitHub's answer still wins at the next fetch.
- What went wrong (`problems.ts`): `problemOf` gives `offline` or `access` with Git's words (`details`), the host's name
  elsewhere, and on GitHub its `cause` (nobody signed in; else `githubRepoAccess`: no such repository, read only);
  `hostRefusal` turns a refused push into a plain line (protected branch, a secret, a file too large, else "<host>
  refused the app"), the host's whole words in `details`. The app's own refusals are `NotReady` in `marketplace.ts`:
  Share and Publish give its `problem` to "Fix with the agent" (`fix`), Install keeps the "Ask the agent" ending.
- Tests never use the user's `gh` sign-in: with it, Enter in the Share dialog creates a real repository. Give them an
  empty `GH_CONFIG_DIR`.

## Not done

- `main/marketplace/marketplace.ts` (~900 lines, no test file) is to be split into listing / updates / own apps /
  publish, with one shared state module for `getState` / `saveState` / `updating`: the first commit of the next large
  change there, so that change is reviewed in small files (the staged downloads, F15, landed without it).
