/** The Skills feature in main: what the rest of main may use (see ../CLAUDE.md). */
export { deleteSkill, enableSkill, moveAppSkills, saveSkill, skillProject, skillScope, skillValues } from './settings'
export { SKILL_TOOLS, registerSkillTools, type SkillChange, type SkillToolName, type SkillToolsHost } from './tools'
export { contextSkills, skillsBriefing } from './briefing'
export { parseFrontMatter } from './front-matter'
export { skillsPlugin, type SkillsPlugin } from './plugin'
