<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/renshi-logo-white.svg">
    <img src="docs/images/renshi-logo.svg" alt="Renshi" height="64">
  </picture>
</p>

<p align="center">
  A desktop app where you and a coding agent work on your project together, with a browser, tests and files around the conversation.
</p>

<p align="center">
  <a href="https://github.com/renshi-work/renshi/releases"><strong>Download</strong></a>
  ·
  <a href="https://renshi.work">renshi.work</a>
  ·
  <a href="#privacy-and-telemetry">Privacy</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
</p>

Renshi runs the coding agent you already use, Claude Code, Codex, GitHub Copilot CLI or DeepSeek, on your own
computer, signed in as you. You talk to it in a chat; around the chat sit the browsers it drives, the documents it
writes, your project's tests and its git changes. You see everything the agent does, and it sees what you show it.

<p align="center">
  <img src="docs/images/screenshot.png" alt="A Renshi session: the chat with the agent on the left, the browser it tests in on the right" width="800">
</p>

## What you can do

- **Run sessions on your projects.** Each session works in a separate copy of the repository on its own branch, or
  in the project folder itself. Several chats and agents can share one session.
- **Let the agent use a browser.** Browsers live inside the session; the agent drives them through Playwright.
  Browser identities keep named sign-ins with their own language, time zone and light or dark mode.
- **Show the agent what you mean.** Comment on an element of a page, take a screenshot or a recording, upload a file,
  or quote part of the chat. Each goes into your next message.
- **Review what it writes.** Documents the agent writes open in the Artifacts tab, where you edit them and leave
  comments it answers.
- **Test.** Run your Playwright suite from the Testing app, in each session; the agent runs and reads it too. The checks and bugs the agent records
  export as a Markdown report.
- **Ship.** See the changes, commit and open the pull request (with the GitHub CLI), from the session.
- **Shape it to your work.** Profiles (instructions and tools per chat), skills, environments with their URLs,
  branches and variables. The agent can also change Renshi's settings for you; it shows each change and asks
  first, unless the chat has full access.
- **Build what is missing.** Ask the agent to build a small app inside Renshi: a view on your tracker, your data or
  any API. Linear, Jira and Odoo apps come included.
- **Choose how much it may do.** Per chat: ask first, auto-accept edits, auto (Claude Code only) or full access.

## Install

Download the latest installer for your system (all versions are on the [releases page](https://github.com/renshi-work/renshi/releases)):

| System | Download |
| --- | --- |
| macOS, Apple Silicon | [Renshi-arm64.dmg](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-arm64.dmg) |
| macOS, Intel | [Renshi-x64.dmg](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-x64.dmg) |
| Windows, x64 | [Renshi-x64-setup.exe](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-x64-setup.exe) |
| Windows, Arm | [Renshi-arm64-setup.exe](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-arm64-setup.exe) |
| Linux, x64 | [Renshi-x86_64.AppImage](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-x86_64.AppImage), [Renshi-amd64.deb](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-amd64.deb) |
| Linux, arm64 | [Renshi-arm64.AppImage](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-arm64.AppImage), [Renshi-arm64.deb](https://github.com/renshi-work/renshi/releases/latest/download/Renshi-arm64.deb) |

Renshi updates itself from the same releases (a `.deb` asks for your password to install an update). The Windows
installer needs no administrator rights.

On Linux, the AppImage needs FUSE 3, which Ubuntu, Debian, Fedora and most desktops already have (the `.deb` needs
no FUSE). If it stops with "Cannot mount AppImage, please check your FUSE setup", install it:

| System | Command |
| --- | --- |
| Ubuntu, Debian, Mint | `sudo apt install fuse3` |
| Fedora | `sudo dnf install fuse3` |
| Arch | `sudo pacman -S fuse3` |

Renshi 0.8.0 and earlier needed FUSE 2 instead, and stopped with "dlopen(): error loading libfuse.so.2":

| System | Command |
| --- | --- |
| Ubuntu 24.04 and later, Debian 13, Mint 22 | `sudo apt install libfuse2t64` |
| Ubuntu 22.04, Debian 12, Mint 21 | `sudo apt install libfuse2` |
| Fedora | `sudo dnf install fuse-libs` |
| Arch | `sudo pacman -S fuse2` |

Renshi is developed on macOS. The Windows and Linux builds are produced by CI but have not yet been tested on real
machines: please [open an issue](https://github.com/renshi-work/renshi/issues) for anything that breaks there.

### Requirements

- [Git](https://git-scm.com/downloads).
- At least one agent, installed and signed in (or connected with an API key):
  [Claude Code](https://code.claude.com/docs/en/setup),
  [Codex](https://developers.openai.com/codex/cli),
  [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli) or
  [DeepSeek](https://github.com/deepseek-ai/deepseek-harness/tree/master/apps/cli) (beta).
  Codex, Copilot and DeepSeek install with npm, so they need [Node.js](https://nodejs.org/en/download).
- Optional: the [GitHub CLI](https://cli.github.com) (`gh`), to clone repositories and open pull requests.
- Linux: a desktop keyring (GNOME Keyring or KWallet) to save API keys and tokens.

Renshi does not bundle the agents: it runs the ones you installed, with your accounts. On first launch it checks for
Git and an agent and helps you install or sign in to what is missing.

## Privacy and telemetry

Renshi runs on your computer. Your projects, sessions, documents and captures stay in local folders. There is no
Renshi server between you and the agent: the agent talks to its own vendor (Anthropic, OpenAI, GitHub or DeepSeek, or
the provider you connected) as it does in your terminal. API keys and tokens are encrypted with your system's keychain.

**Renshi sends no conversations.** Release builds send the Renshi team two things, always on, with no setting to turn
them off:

- **Crash reports** ([Sentry](https://sentry.io)): errors and stack traces from Renshi itself. Full file paths and web
  addresses are cut out before sending, and no memory dump or IP address is included.
- **Usage events** ([PostHog](https://posthog.com)): which features are used, agent and model ids, counts and flags,
  the app version and the OS. Never prompts, page content, URLs, paths or credentials.

Both are tied to a random id per install and the name you give at first launch (you can change it in
Settings → General). Builds you make from source send nothing. The code that sends all of this is in
[`src/main/telemetry/`](src/main/telemetry/). Privacy policy: [renshi.work/legal/privacy-policy](https://renshi.work/legal/privacy-policy).

## Build from source

You need [Node.js](https://nodejs.org) 24, [pnpm](https://pnpm.io) (the version in `package.json`'s
`packageManager` field) and Git. On Linux, `node-pty` is compiled during the build, so you also need a C/C++ build
toolchain.

```sh
pnpm install
pnpm dev       # run the app
pnpm check     # typecheck, lint and unit tests
pnpm dist      # build the installers for your system into dist/
```

[`CLAUDE.md`](CLAUDE.md) is the map of the code and the rules it follows, for you and for your coding agent.

## Contributing and security

Bug reports, ideas and pull requests are welcome: read [`CONTRIBUTING.md`](CONTRIBUTING.md). Pull requests go to the
`rc` branch.

Report vulnerabilities privately, never in a public issue: see [`SECURITY.md`](SECURITY.md).

## License and trademarks

Renshi's source code is licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Neocap SRL; see
[`NOTICE`](NOTICE).

The Renshi name, logo and app icons are not covered by that license. If you publish a fork, give it your own name and
logo: see [`TRADEMARK.md`](TRADEMARK.md).

Some files in this repository come from other projects and keep their own licenses:

- the skills in [`.agents/skills/`](.agents/skills/NOTICE.md), from shadcn-ui/ui, mattpocock/skills,
  emilkowalski/skills, vercel-labs/web-interface-guidelines and humanlayer/humanlayer
- the agents' marks, from lobehub/lobe-icons ([license](src/features/agents/renderer/marks-LICENSE.md))
- the file-type icons, from vscode-icons ([license](src/renderer/src/assets/file-types/LICENSE))

The installed app comes with a `THIRD-PARTY-NOTICES.txt`, with the licenses of the third-party software it includes.

## Contact

- Help with Renshi: [support@renshi.work](mailto:support@renshi.work)
- Anything else: [hello@renshi.work](mailto:hello@renshi.work)
