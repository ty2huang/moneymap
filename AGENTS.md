# Rules for working in this repository

- Avoid shortcuts and tech debt. Build things optimally the first time, unless an external dependency prevents it.
- Before you ask Greptile to review a pull request, have a subagent review it and fix what holds up. Each Greptile review costs credits, so ask only once checks pass and you expect no more pushes.

## Comments

- Only write a comment if a careful reader could make a mistake without it. Good reasons are why something is done, a limit set from outside, a unit or format, or an effect somewhere else.
- Try a clearer name, a type or a test first.
- Don't restate the code, narrate steps, label sections or describe past changes.
- In API definitions, include what a caller needs to know. They shouldn't have to read the server's code to use it.
- If something isn't done optimally, say why and link to the source.
- When code changes, fix or delete its comments in the same change.
