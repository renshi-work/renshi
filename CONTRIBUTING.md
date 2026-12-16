# Contributing to Renshi

Renshi is open source: bug reports, ideas and pull requests are welcome.

## Report a bug or suggest an idea

Open a GitHub issue. For a bug, include:

- the Renshi version (Settings → General),
- your OS and its version,
- the agent: Claude Code, Codex, Copilot or DeepSeek,
- the steps to reproduce,
- what you expected, and what happened instead.

Never paste API keys, tokens or other secrets in an issue, a log or a screenshot.

## Security issues

Do not open a public issue. Follow [`SECURITY.md`](SECURITY.md).

## Set up

You need:

- [Node.js](https://nodejs.org) 24 (the version CI uses),
- [pnpm](https://pnpm.io) at the version in the `packageManager` field of `package.json`,
- [Git](https://git-scm.com),
- one agent installed and signed in, to try a chat: Claude Code, Codex, Copilot or DeepSeek.

Then:

```sh
pnpm install   # install the dependencies
pnpm dev       # run the app
pnpm check     # typecheck, lint and unit tests
pnpm dist      # build the installers for your system into dist/
```

## Make a change

- For anything bigger than a small fix, open an issue first so we can agree on the approach.
- Branch from `rc`, the default branch, and open your pull request against it. `main` only receives releases.
- Keep pull requests small: one change each.
- Read [`CLAUDE.md`](CLAUDE.md) and the `CLAUDE.md` of each folder you change. They are the map of the code and the
  rules it follows, for you and for your coding agent. Domain words are in [`GLOSSARY.md`](GLOSSARY.md), decisions in
  [`docs/adr/`](docs/adr/).
- Run `pnpm check` before you open the pull request. `pnpm lint:fix` fixes most style issues.
- Write commit subjects for readers: they become the release notes.
- In the pull request, say what changed and why. Add a screenshot or a short video for UI changes.

## Dependencies

A dependency shipped in the app must allow use in an Apache-2.0 product: MIT, ISC, BSD, Apache-2.0 and similar. No
GPL or AGPL. Check the license before you add one (`pnpm licenses list --prod`) and ask in the issue first for any
other license, such as LGPL, MPL, source-available or proprietary.
[`docs/adr/0008-apache-2-license.md`](docs/adr/0008-apache-2-license.md) explains why.

Versions are exact: `pnpm add` writes them so, and refuses a version less than three days old (`pnpm-workspace.yaml`).
GitHub Actions are pinned to a commit, with the version in a comment. Dependabot proposes the updates every week.

Code or assets copied from another project keep their own license: put the license file next to them and say where
they come from.

## License of your contributions

Renshi is licensed under the [Apache License 2.0](LICENSE). Unless you explicitly state otherwise, any contribution you
send for inclusion in Renshi is under the same terms (section 5 of the license). There is no CLA to sign and no
sign-off to add.

Send only work you have the right to contribute: your own, or code under a compatible license whose origin you name in
the pull request.
