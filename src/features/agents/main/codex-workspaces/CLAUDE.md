# The Codex account's workspaces

A ChatGPT account can belong to several workspaces (personal, organizations), each with its own models and limits. Not a
session's workspace (GLOSSARY.md): say "Codex workspace" where both could be meant.

- `workspaces.ts` lists them and switches: Codex's own `accountSession/list` and `accountSession/switch`
  (`app-server.ts`: one short `codex app-server` per read or switch). Experimental, from Codex 0.166 (`FIRST_VERSION`);
  an older one gives `needsVersion`, a failed read keeps the account's last list and shows nothing.
- Read when Codex is first ready on its own sign-in, when the account or its workspace changed (also in a terminal),
  when Settings or a model picker opens on an old list, and on "Refresh". Never for an API key.
- A switch (`switchCodexWorkspace`) waits for the running Codex turns (they keep the credentials they started with), then
  holds new ones (`turns.ts`: `CodexRunner.send`, titles) until Codex switched and its status and models were read again.
  Each step is on `CodexWorkspaces.change`. A workspace with its own sign-in (SSO) opens the browser: chats run meanwhile.
  Cancel ends a wait, never a switch being made. Codex puts the old workspace back when it fails (`failed`).
- The choice lives in Codex's sign-in (`$CODEX_HOME/auth.json`), shared with the terminal: Renshi saves none.
  `account.ts` reads it. The workspace is part of `connectionFingerprint`, so chats resume in a new process and the model
  list is read again whoever switched.
- Workspace ids, names, emails and Codex's own error messages are never logged or sent in telemetry.
- `openChatCodexAppServer` starts one with a chat's env (its `CODEX_HOME`, its PATH) for another feature's read: Codex's
  plugins (`src/features/codex-plugins/CLAUDE.md`).
- Tests run `main/testing/fake-codex.mjs`, a scripted app-server.
- `codexChatgptSignIn` gives features/skills' ChatGPT skills the tokens of `account.ts` (`codexChatgptTokens`) while Codex
  is usable on its own sign-in, `onCodexSignIn` each look at its status; `refreshCodexSignIn` has Codex refresh an
  expired token (`account/read` with `refreshToken`), which Codex writes. Tokens are never logged.
