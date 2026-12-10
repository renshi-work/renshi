import type { ProviderId } from '../../../shared/core/agents'
import { AcpRunner } from './acp'
import { acpLaunch } from './acp-launch'
import { ClaudeRunner } from './claude'
import { CodexRunner } from './codex'
import { CopilotRunner } from './copilot'
import { DEEPSEEK } from './deepseek'
import type { Runner, RunnerHost } from './runner'

/** The runner of a chat's agent, driving the CLI the user installed through its vendor's SDK, or over ACP (DeepSeek). */
export function createRunner(provider: ProviderId, host: RunnerHost): Runner {
  switch (provider) {
    case 'claude':
      return new ClaudeRunner(host)
    case 'codex':
      return new CodexRunner(host)
    case 'copilot':
      return new CopilotRunner(host)
    case 'deepseek':
      return new AcpRunner(host, DEEPSEEK, () => acpLaunch(DEEPSEEK, host))
  }
}
