# App keys and holders

- A manifest key (`AppKeyDef`: name, label, service, link, description) is each holder's own value, never the app's.
  Secret unless `secret: false` (plain, with a `placeholder`; `format: "site"` = a web address kept as its origin).
  Secret values go to the keychain store `app-secrets.json` keyed `<holder id>:<NAME>`, plain ones to `keyValues` in
  settings.json. Rules in `shared/keys.ts`.
- Pages and server.ts only write `{{NAME}}` (or `{{basic:USER:PASSWORD}}` for Basic sign-in) in a request's address or
  headers, and in a string body for keys with `inBody` (any other `{{…}}` there stays); main fills it (`fillKeys`,
  `server/fetch.ts`), so a value never reaches a renderer, an app's files or the agent. An app encodes any outside text
  it puts in an address or a body so it cannot bring a `{{KEY}}`.
- `optional`: the forms, the checks and `keysComplete` do without it. A plain one (`fillsEmpty`) fills `{{NAME}}` as ''
  without a value, a keyed header left empty is not sent, typed blank ('' in `typed`) clears it (`enteredKeys`). A secret
  one never fills empty: a server naming it waits for it (`serverKeys`), a blank field keeps it (Odoo's MCP key).
- A mail server in hosts (`imaps://{{IMAP_SERVER}}`, `smtps://host:port`) takes a secret only through
  `mailConnection` (`../server/CLAUDE.md`), never a web request; "Goes only to" shows the server typed.
- Hosts: a secret is filled only toward its hosts (`AppKeyDef.hosts`, else the default of `keyHostPatterns`:
  link host + subdomains, the origins of the vendors' servers that use it, site keys), over https (http to loopback). `filled` decides the origin with plain
  keys in and `x` for secrets (a body's too), then checks it does not move once filled. Redirects are followed by hand
  (5 hops, no https→http); toward another origin only `Accept` / `Content-Type` follow, and never a body (a 307/308 with
  one fails). Echoed values are redacted to `{{NAME}}`. `FetchScope.origins` keeps every request to given origins.
  A vendor's MCP server (`remoteSource`) fills through the same rule (`filledRequest`) with `redirectPolicy: 'same-origin'`.
- Hosts are frozen on the holder (`keyHosts`) when the user enters a key (`keepKeys`): from the holder's own manifest,
  the card's shown defs, or at `createInstallation` (a preview's move with its keys); never from a caller's `of`.
  `renshi/*` derive from the shipped manifest. A holder from before derives them once (`keyHostsOf`). The manifest gives
  every secret its hosts resolved, so the key fields show "Goes only to …" (`keyHostsLine`).
- `local` (a secret one only): it may be written in the `env` of a package's server, so it leaves main for that program. The
  programs join its hosts as `program:<package>` (`programPattern`, from the manifest's servers, never from `hosts`): frozen with
  them, said with them ("Goes only to the program pg-mcp on this computer"), checked by `filledEnv`. A key entered before
  its app gave it to the program is refused until Change key.
- Holder (`holders.ts`): an installation, or a preview with no installation made from it (`Settings.appPreviews`, id =
  its `appKey` `artifact:<session>:<artifact>`). A preview whose installation exists borrows it (`fetchScope`). Keys,
  checks and the servers all take holders; the first Install (`createInstallation` with `builtIn`) moves the
  preview's to the installation (`forgetPreview`).
- Checks: server.ts may export `checkKey(name, value)` (`value` is `{{NAME}}`, never the secret) or, when the fields only mean something together, `checkKeys()`:
  `{ ok, account?, user? }`; a refusal may name the field at fault (`refusedKeys`) and say its own `line` (kept in
  `keyChecks`, shown instead of Renshi's sentence: `refusedLines`), a throw (offline) keeps the last state. Run on server.ts alone (`buildServer`) loaded in a throwaway child (`withFreshServer`) with its own data folder
  removed after (`withScratchData`), in the install dialog before Install, on Change and 5 s after launch
  (`checkInstalledKeys`), kept as `keyChecks`; there a refusal marked `away` (SDK 1.7) keeps a check that passed. Without a check only the value's last characters show.
- `describeKeys(values)` (`describeAppKeys`, contract `apps.describeKeys`): the forms (`use-app-keys`) call it, debounced,
  once a site key holds an address (before that it answers the site keys alone, without asking the app), with the plain
  values only, as a check runs, its fetch limited to the typed sites' origins (`FetchScope.origins`). The answer (`KeysDescription`, kept to the manifest by `keysDescription`) decides the
  fields shown (others not required nor saved), fills untyped ones, gives choices, hints, numbered `steps`, a line, a
  `problem` that blocks Install. Null = the app has none; `{}` = it failed. Change key asks the secret alone while every required
  plain key is saved ("Change ‹address›" shows the rest), still describing it with the saved values: its label, link, steps, line.
- An app without a site key is asked once a plain value is typed (the form shows its first plain key and the secrets
  until then). SDK 1.4: `labels`, `links` (https) per key; a hidden key `fill` gives is saved.
- check_app asks for each missing key through the composer's `AskCard` (`PermissionRequest.appKey`,
  `chat.apps.askAppKeys`), once per key and chat. Save runs the check (`SessionManager.pendingAppKeys`); a refusal
  keeps the card up.
- The lines the user reads ("Connected to ‹account› as ‹user›", "‹service› no longer accepts this key" with a `warning`
  dot on its Settings row, "‹service› did not accept this key.") are `renderer/apps.ts`'s.
- Accounts (SDK 1.6, manifest `accounts`, `shared/accounts.ts`): account `1` is the installation's flat keys (a v1
  installation, nothing moved); each other one is an `AppInstallation.accounts` entry, its own holder `<id>~<account>`
  (`holderOrAccount`, `saveHolder`, `ownerId`), keychain `<id>~<account>:<NAME>`, its own `keyHosts`, no servers. `addAccount`
  checks only what is typed (never another account's keys) and refuses a label already there; the first ever goes in the
  flat keys. `removeAccount` clears its keys (`1`: the set's flat ones), then server.ts hears `onAccountRemoved`
  (`handlers.ts`). `checkInstallationKeys` checks each account. `fetchScope(source).account(id)`: an account's keys
  for `mailConnection`; `keyInUse` is false for a removed account's.
- Not done: "Use the key of ‹an installation›" in the composer card (a second app for an installed service asks again);
  after an update that adds a host, the key is not sent there until Change key (no update-time dialog); host binding does not hold against a page asking with another installation's source (F03).
