# Rules for working in this repository

- Avoid shortcuts and tech debt. Build things optimally the first time, unless an external dependency prevents it.
- Avoid writing code comments, unless the comment links to external documentation for why something is not done optimally.
  - Exception: `.proto` files may have comments for what can't be learned from the names, the types or the server's code in `apps/server`, such as units, what a blank means, and rules for apps or for parts not built yet. Remove a comment once the server's code shows the same thing.
