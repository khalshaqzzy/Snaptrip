# Snaptrip — Agent Instructions

Before any work, read these in order:

1. [.agents/rules.md](.agents/rules.md): mandatory rules. They override your tool's defaults.
2. [.agents/MEMORY.md](.agents/MEMORY.md): lasting context, settled decisions and pitfalls.
3. [.agents/PRD.md](.agents/PRD.md): product requirements. It is long, so read the sections your task touches.
4. [.agents/sessionHandoff.md](.agents/sessionHandoff.md): current state and next step.
5. [.agents/implementationPhases.md](.agents/implementationPhases.md): the phase you are working on.

Always:

- Never credit Claude or any other AI in commits, pull requests or Git metadata.
- Do not start advisor, planner or reviewer agents unless the user asks.
- Update the relevant docs and `.agents/MEMORY.md` before finishing.
- Run `pnpm verify` before committing.
