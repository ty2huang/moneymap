# Rules for working in this repository

- Avoid shortcuts and tech debt. Build things optimally the first time, unless an external dependency prevents it.
- Avoid writing code comments, unless the comment links to external documentation for why something is not done optimally.
  - Exception: `.proto` files. Keep, and write, comments for what the names and types can't say: what a blank means, signs, units, formats, currency, rules between fields, message order and reasons. Don't write ones that restate the code.
