# Agents (renderer): pickers and settings pages

Exports `AgentMark`, `AgentPicker`, `ModelPicker`, `PermissionsMenu`, `pickAgent` / `tellDropped`, `useCatalogs`, `useProviders` / `refreshProviders`, `useOutdatedAgent` / `OutdatedAgentCard`, and the Settings pages
`agentsSettingsPage` / `modelsSettingsPage` with their search rows (through the settings registry).

## Pickers

- They sit together at the right of every chat's composer, in the same place before and after the first message. Agent
  and model are picked separately, like VS Code's chat.
- `AgentMark`: each agent's logo, one colour (`currentColor`), `size-3.5`; `AGENT_MARKS` is a `Record<ProviderId, …>`.
  Paths copied once from `@lobehub/icons-static-svg` (MIT, `marks-LICENSE.md`), no dependency.
- `AgentPicker` is the mark and a chevron (`aria-label` "Agent: ‹name›"); once the conversation started (`fixed`) the
  mark alone, `role="img"`, no menu, its name in a tooltip. Its menu lists the connected agents, each after its mark (plus the one in use, flagged "Not connected" or "Needs an update") and "Add agent…" (Settings →
  Agents) while one is not set up. Switching resets model, effort and Fast to that agent's defaults
  (`agentSwitch`, shared with core's `Chat.configure`) and keeps the permission mode the user chose.
- `ModelPicker` lists only that agent's models as read in this run (`useCatalogs`), in its CLI's words: each a name
  over its description (`CutText`: names on up to 2 lines, descriptions 3, then cut, whole after 1 s), its loadout models first, then the model's
  levels (`effortOptions`, with descriptions: `w-64`) and Fast (`fastOption`), neither on a model without them, and
  "Edit defaults". While read: one loading line; failed: `CatalogState.tsx`'s error, "Try again" and "Configure
  ‹agent›" (`onConfigure`). The button keeps a picked model's name; none yet: "Loading models…" or "No model" (DeepSeek's, once read: "Default"). Opening
  it calls `refreshCatalog`; its heading names the Codex workspace when there are several (`chosenWorkspace`).
- Picking fits the rest (`pick-options.ts`: `pickModel`, `pickAgent`, the rules of `shared/capabilities.ts` main uses
  too). What the model or agent cannot keep is told by one toast (`tellDropped`), once main has the change; never in the
  picker, on load or on restore. A loadout slot brings its own effort and Fast.
- `PermissionsMenu`: the modes `permissionModes` gives the agent and model, named by `permissionLabel` ("Sandboxed" for
  Codex and DeepSeek), explained by `PERMISSION_HINTS`, which must stay true to the runners. Its last line
  (`permissionNote`) says the model has no Auto, or which choice comes back with another agent (not once the chat started).
- In a narrow composer (its card is the `@container`) `AgentPicker` and `PermissionsMenu` are 24 px squares under
  `@lg`, without chevron or label, named in a tooltip (`IconOnlyTooltip`); the model loses its effort under `@sm` and its name truncates, at any width, when
  the row is full. `narrow` on `AgentPicker` and `ModelPicker` turns it on: the project set-up form has no container.
- In a started chat the pickers change the next message: the agent process restarts with them, resuming the
  conversation, unless `Runner.update` applies model or permission mode live. The agent itself is fixed once the
  conversation started.

## Settings → Agents (page id `agents`)

`AgentsSettings` → `AgentAuthentication` (one tab per agent; no kind cards when an agent has one kind, as Copilot) and
`ModelListEditor` for user models. Tabs keep their place during a visit; an added one goes at the end (`agentTabOrder`). Install and sign-in open a terminal on every OS. Secret fields are sent to the
keychain, never kept in settings. `CodexWorkspace` picks the ChatGPT workspace when there are several (`ACCOUNT_WORKSPACES`) and says
how a switch goes; with one it is a row of the facts.

## An agent that needs an update (`OutdatedAgent.tsx`)

- Its Settings tab (amber dot) and a card above the composer of its chats say what is installed and needed, with
  "Update" (`installAgent`: a terminal with the command for that copy), "Get Node.js" or Renshi's own update, and
  "Check again". Send is off and the draft stays. `useCheckAgain` also looks when the window gets the focus back.
- A look takes seconds and several run at once: give each answer to its `startLook`, which drops an overtaken one.

## Default models (page id `models`)

`DefaultModelsSettings`: the loadout's slots (`ModelLoadout`: effort and Fast as its model has them, Make default, Remove), filled from
`AgentModelColumns` (every model of each connected agent once read, drag or click; else the loading line or the error of
`CatalogState.tsx`; "Configure …" for an agent not connected),
then default permissions with what each connected agent runs (`defaultPermissionLine`). Opening the page refreshes the
connected agents' lists. A new slot is `newSlot` (fitted, Fast off). Always save through the `loadout` action, never a patch: it also sets
`defaultProvider` and each agent's defaults from its first loadout model.
