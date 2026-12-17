import { testing } from '../instance'
import { toolsOf } from '../tools'

/** Testing's server for the agents: its tools are these exports (`renshi.mcp.tests`). */
export const { list_test_cases, run_tests, wait_for_test_batch, list_test_batches, read_test_batch, stop_test_batch, read_test_result } = toolsOf(testing)
