# Agents (renderer): pickers and settings pages

Exports `AgentMark`, `AgentPicker`, `ModelPicker`, `PermissionsMenu`, `useProviders` / `refreshProviders`, `useOutdatedAgent` / `OutdatedAgentCard`, and the Settings pages
`agentsSettingsPage` / `modelsSettingsPage` with their search rows (through the settings registry).

## Pickers

- They sit together at the right of every chat's composer, in the same place before and after the first message. Agent
  and model are picked separately, like VS Code's chat.
- `AgentMark`: each agent's logo, one colour (`currentColor`), `size-3.5`; `AGENT_MARKS` is a `Record<ProviderId, …>`.
  Paths copied once from `@lobehub/icons-static-svg` (MIT, `marks-LICENSE.md`), no dependency.
- `AgentPicker` is the mark and a chevron (`aria-label` "Agent: ‹name›"); once the conversation started (`fixed`) the
  mark alone, `role="img"`, no menu, its name in a tooltip. Its menu lists the connected agents, each after its mark (plus the one in use, flagged "Not connected" or "Needs an update") and "Add agent…" (Settings →
  Agents) while one is not set up. Switching resets model, effort and fast mode to that agent's defaults
  (`agentSwitch`, shared with core's `Chat.configure`) and keeps the permission mode.
- `ModelPicker` lists only that agent's models, its loadout models first (those its connection still offers), then
  effort, the Fast switch (only agents in `FAST_MODE`) and "Edit defaults".
- `PermissionsMenu`: Ask first / Auto-accept edits / Auto / Full access. Auto is shown only for agents in `AUTO_MODE`.
- In a narrow composer (its card is the `@container`) `AgentPicker` and `PermissionsMenu` are 24 px squares under
  `@lg`, without chevron or label, named in a tooltip (`IconOnlyTooltip`); the model loses its effort under `@sm` and its name truncates, at any width, when
  the row is full. `narrow` on `AgentPicker` and `ModelPicker` turns it on: the project set-up form has no container.
- In a started chat the pickers change the next message: the agent process restarts with them, resuming the
  conversation, unless `Runner.update` applies model or permission mode live. The agent itself is fixed once the
  conversation started.

## Settings → Agents (page id `agents`)

`AgentsSettings` → `AgentAuthentication` (one tab per agent; no kind cards when an agent has one kind, as Copilot) and
`ModelListEditor` for user models. Tabs keep their place during a visit; an added one goes at the end (`agentTabOrder`). Install and sign-in open a terminal on every OS. Secret fields are sent to the
keychain, never kept in settings.

## An agent that needs an update (`OutdatedAgent.tsx`)

- Its Settings tab (amber dot) and a card above the composer of its chats say what is installed and needed, with
  "Update" (`installAgent`: a terminal with the command for that copy), "Get Node.js" or Renshi's own update, and
  "Check again". Send is off and the draft stays. `useCheckAgain` also looks when the window gets the focus back.
- A look takes seconds and several run at once: give each answer to its `startLook`, which drops an overtaken one.

## Default models (page id `models`)

`DefaultModelsSettings`: the loadout's slots (`ModelLoadout`: effort, Make default, Remove), filled from
`AgentModelColumns` (every model of each connected agent, drag or click; "Configure …" for an agent not connected),
then default permissions and fast mode. Always save through the `loadout` action, never a patch: it also sets
`defaultProvider` and each agent's defaults from its first loadout model.
