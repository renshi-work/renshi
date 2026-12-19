# An app's server host, and the sessions it works in

How server.ts runs at all (tiers, the child, its guards, `fetch` through main): `../CLAUDE.md`, "Running an app". This
file holds what main does for it beyond a request: what an app with `"session": true` gets on top (plan:
`docs/architecture/app-powers-plan.md`, section 3), its own tools, and mail.

## A call's context

- `callAppServer(source, name, args, from)`: `from` (`AppCall`) says who calls and from which session. A page's
  (`callFromPage`, `page-calls.ts`) is known by an id the window gives its frame, never the page's word; its calls'
  `signal` fires when the frame goes (`pageClosed`, every one at a reload). An agent's call of the app's own tool (`ownSource`)
  passes `agentCall(chat, toolName, signal)`: its commands are asked as `Chat.approveJob` asks, within `TOOL_TIMEOUT` (900 s).
- The function gets a `ToolContext` last, after the arguments it names that the caller left out. Only an app with
  `"session": true` gets `session` (`wantsSession`, kept with its loaded code); a page's call of any other app brings its
  arguments alone, as before. A draft (no message sent yet: its place may change, it has no files folder) gives none:
  the call comes as from the sidebar, and the page's `useSession()` is undefined there too.
- The child never names a session: it gets a `grant` per call (one shared by a session's page calls), and each method of
  its `session` object asks main with it (`SessionLink.ask`, `app-jobs.ts`). Main parses what comes (`SESSION_ASK`): a
  command's shape, `log` inside the data folder's `files` or `filesDir` wherever links lead, `key` made per installation, and runs
  it through `SessionJobs` as the grant's caller. Variables give names only. `oldTestBatches` gives Testing alone the
  batches Renshi's built-in tests kept (`tookOverTests`), any other app none. A preview the user did not allow runs
  nothing and reads no name (`allowed()`; check_app asks, `needs.ts`' `session` line).

## The app's own tools

- An app's `mcp.<name>.tools` modules are bundled with server.ts into one program (`serverProgram`, `../build/CLAUDE.md`), so a
  tool and server.ts share their state. `tools-entry.ts`, in the child: the exports made with `tool()` of `@renshi/server`
  (marked), listed with their `input`'s JSON Schema (zod, given by Renshi like Drizzle) and what is wrong in the module
  (`problems`, check_app's lines). The listing comes with `loaded`; `appToolListing` keeps it with the build (a throwaway
  child once, `.tools.json` in the data), so a chat that starts starts nothing.
- A call goes by path `[TOOL_CALL, server, name]` (`callTool`): its input checked against `input` before `run`, for a page
  (`mcp` of `@renshi/app`, `toolFromPage`, no time limit while the page is open) as for an agent (`callAppTool`). A page gets
  `run`'s data, an agent `forAgent`'s answer, else the data as JSON.

## Writing in a session's files

`filesDir` is the app's own folder in the session's files (`appSessionFilesDir`, `../files/CLAUDE.md`). Node takes the
folders a child may write in at its start, so a child below `system` may write in one folder of links beside its data,
`<app-data>/.sessions/<holder>/` (`session-links.ts`, `hostFlags`' `sessions`), where main keeps a link (a junction on
Windows) per session to that folder: server.ts gets the link. It is made again at each call, refused when the folder
leads out of the session's files. A link put inside it by what runs in the session is followed: accepted, as for
`fileUrl`. The child cannot make links itself. A session's links go with it, a holder's with its uninstall.

## The process' life

- `AppJobs` (one per holder, kept across its processes) and a `SessionLink` per process. While one of its jobs runs (a
  `detached` one aside) the child is not stopped for idleness; a call over its time fails alone (its `signal` fires), and
  the child is killed only when it no longer answers a ping and no job runs.
- When the child goes, its jobs stop. The jobs whose end it never heard are kept in `jobs.json` of its data (never
  copied from a preview) and given to `onJobsLost(jobs)` at its next start, before any call.
- While a job runs, and 30 s after, main looks at the app's database every 300 ms (`noteData`): pages follow what it saves.
- An update waits for its installations' jobs (`appJobsEnded`); an uninstall stops them (`forgetJobs`). A deleted session
  has stopped its jobs; then each installed app with `session` hears `onSessionDeleted(id)`.
- Tests: `app-jobs.test.ts` runs a small app in real children (Node 24+, run locally as Mail's tests below).

## Mail: a signed-in connection (SDK 1.4)

- `mailConnection({ protocol, server, user, password })` of `@renshi/server` (`mail.ts` `openMail`): each field may
  hold `{{NAME}}`. Main resolves the server once (a preview's lookup refused on this computer's network, Renshi's
  own ports never), connects, encrypts (TLS at once on 993 / 465, else STARTTLS before anything else is sent), checks
  the certificate (Node's and the system's authorities), signs in (AUTHENTICATE PLAIN, else LOGIN; SMTP AUTH PLAIN,
  else LOGIN) and only then relays the stream to the child, starting with `* PREAUTH [CAPABILITY …]` or `220 …`. The
  password never crosses to the child.
- The stream's `user` says who it signed in as, unless `user` held a secret; its `server` names the server reached as
  `mailServerLabel` writes it (a plain key: "imap.example.com", its port when not the usual one).
- The rules of a request (`../keys/CLAUDE.md`): `server` takes plain keys only; each secret in `user` / `password`
  goes only to a server its hosts name, `imaps://{{IMAP_SERVER}}` or `smtps://host:port` (`mailHostAllowed`,
  `shared/mail.ts`); none while `describeKeys` runs (`FetchScope.origins`). Only this computer may go unencrypted,
  its certificate unchecked (Proton Mail's bridge, a test server).
- SDK 1.6: `account` names whose keys and frozen hosts (`accountScope`, `FetchScope.account`), so account B's password
  never goes to A's server; none = the first; an unknown one fails `MAIL_NO_KEY`. A child may keep
  `mailConnectionsFor(accounts)` open (8, or two per account and four more). `accounts()` comes in `ServerLists`
  (`accountInfos`, never a secret).
- Its error's `code`: `MAIL_PASSWORD` (the server's words, a key echoed as `{{NAME}}`), `MAIL_SERVER`,
  `MAIL_UNREACHABLE` (1.7: not reached, or no answer in 30 s), `MAIL_CERTIFICATE`, `MAIL_REFUSED`, `MAIL_NO_KEY`.
  A refusal reads "‹server› refused the sign-in: ‹its words›".
- The bytes cross the IPC channel (`remote.ts` `mail-*` messages; `process.ts` keeps at most 8 per child, closed
  with it). The child's stream (`MailStream`, `host-entry.ts`) is shaped as the socket ImapFlow (`transport`) and
  Nodemailer (`getSocket`) drive.
- `imapflow`, `nodemailer` and `postal-mime` are the host's own, as Drizzle is (`PROVIDED`): an app lists them and
  needs no npm (`SERVER_PROVIDED`, `build/packages.ts`).
- `mailServers(address)` (`mail-servers.ts`): a known provider, the domain's SRV records, its MX (Google Workspace,
  Microsoft 365), then `imap.` / `smtp.` / `mail.` of the domain on the port that answers (no local address);
  Microsoft is named with no server. Kept 10 minutes per domain.
- Tests: `mail.test.ts` against `mail-test-server.ts`, a scripted IMAP and SMTP server with its own certificate;
  the relay in a confined child in `process.test.ts`, the Mail app on a real Dovecot in `mail-app.test.ts` (when
  `RENSHI_DOVECOT` is set), on Node 24+ (CI), locally
  `ELECTRON_RUN_AS_NODE=1 electron node_modules/vitest/vitest.mjs run src/features/apps/main/server/`.

## A paste's web pictures (SDK 1.6)

`web-pictures.ts` (`fetchWebPictures`, op `webPictures`, only on the user's press): http(s) only, no credentials nor
`{{` in the address, no key, cookie or Referer sent. Each connection's names are checked at connect (`refuseLocal`'s
rule, IP literals refused), every redirect too (5 at most, never https to http). 15 s, 10 MB streamed, 4 at once; PNG,
JPEG, GIF or WebP by type and first bytes. Errors in the user's words. Tests: a local server, a fake lookup.
