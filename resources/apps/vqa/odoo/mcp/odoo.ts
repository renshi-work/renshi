import { odoo } from '../instance'
import { toolsOf } from '../tools'

/** Odoo Project's server for the agents (`renshi.mcp.odoo`, instead of Odoo's own where that one is not given): its tools are these exports. */
export const { initial_context, get_models, get_fields, search, read_group, find_tasks, read_task, create_task, update_task, post_message, log_time } = toolsOf(() => odoo)
