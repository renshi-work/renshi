# Environment
This session runs against the "Staging" environment of the application. The worktree was branched from origin/develop, the branch of this environment. The application runs at https://staging.shop.test.

# Variables
These environment variables are set in your shell (and in the user's terminals) for this session. Use them (base URLs, accounts, API keys) instead of hard-coding or guessing values:
- `GLOBAL_TOKEN` (secret): Token for the shared test service
- `API_BASE` = `https://api.shop.test`
- `ADMIN_EMAIL` = `admin@shop.test`: The admin account
- `ADMIN_PASSWORD` (secret)

Secret values are not shown to you, on purpose. In code read secrets from the environment (process.env.GLOBAL_TOKEN), in the shell use $GLOBAL_TOKEN. Never print, echo or log a secret value and never write one into a file.

# Project instructions
Follow these for this project:
Always test in Dutch first.
