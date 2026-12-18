#!/bin/zsh
# REFERENCE ONLY (browser-extensions-plan.md, wave 2): the POC's matrix runner, with its paths of the time.
cd /Users/anouarel-mourabit/Documents/DEV/renshi-home-repo/renshi/.claude/worktrees/agent-ab83e26573e2ee358
run() { # label hide agent
  rm -rf /private/tmp/claude-501/-Users-anouarel-mourabit-Documents-DEV-renshi-home-repo/764f109d-e954-4190-bed0-72d9a14c6060/scratchpad/r2-$1 && mkdir -p /private/tmp/claude-501/-Users-anouarel-mourabit-Documents-DEV-renshi-home-repo/764f109d-e954-4190-bed0-72d9a14c6060/scratchpad/r2-$1
  RENSHI_EXTENSIONS_DIR=/private/tmp/claude-501/-Users-anouarel-mourabit-Documents-DEV-renshi-home-repo/764f109d-e954-4190-bed0-72d9a14c6060/scratchpad/ext-fake RENSHI_EXTENSIONS_HIDE=$2 RENSHI_EXTENSIONS_AGENT=$3 RENSHI_EXTENSIONS_LABEL=$1 timeout 480 pnpm try /private/tmp/claude-501/-Users-anouarel-mourabit-Documents-DEV-renshi-home-repo/764f109d-e954-4190-bed0-72d9a14c6060/scratchpad/tools/walls-check.cjs --timeout 420 --out /private/tmp/claude-501/-Users-anouarel-mourabit-Documents-DEV-renshi-home-repo/764f109d-e954-4190-bed0-72d9a14c6060/scratchpad/r2-$1 > /private/tmp/claude-501/-Users-anouarel-mourabit-Documents-DEV-renshi-home-repo/764f109d-e954-4190-bed0-72d9a14c6060/scratchpad/r2-$1/try.out 2>&1
  echo "$1 exit $?"
}
for spec in "$@"; do run ${(s/:/)spec}; done
