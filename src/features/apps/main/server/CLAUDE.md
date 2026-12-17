# An app's server host

How server.ts runs (its child process, tiers, `fetch` through main): `../CLAUDE.md`, Running an app. This file holds
what main does for it beyond a request.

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
- Its error's `code` says what failed: `MAIL_PASSWORD` (the server's words, a key echoed put back as `{{NAME}}`),
  `MAIL_SERVER`, `MAIL_CERTIFICATE`, `MAIL_REFUSED` (Renshi), `MAIL_NO_KEY`. A sign-in has 30 s. A refused one reads
  "‹server› refused the sign-in: ‹its words›".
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
