/** The apps' calls to main and their events (features/apps): the skills installed apps bring. Read on use: importing this touches no `window`. */
export const appsClient = () => window.api.apps
/** The ChatGPT account's skills, read by main with Codex's ChatGPT sign-in (this feature's contract). Read on use. */
export const chatgptSkillsClient = () => window.api.chatgptSkills
