# field-notes

Investigations of other tools and frameworks, published with everything needed to run them again: the code, the scripts, the profiles and the numbers.

Each folder is one investigation. Its README states the question, the setup, the results and how to reproduce them, and links the issues reported upstream.

| Folder | Question |
|---|---|
| [`react-ssr-on-bun/`](react-ssr-on-bun/) | Why React Router's server spends four times more CPU per rendered element on Bun than on Node.js |
| [`rsc-per-element/`](rsc-per-element/) | Where React Server Components spend server CPU per rendered element, against the same page without them |

## Rules

- Released versions only, named with their exact version in each folder.
- Each number names the machine it ran on. Numbers measured outside a dedicated machine are given as ratios between variants measured in the same session; their absolute values are not compared with anything else.
- Reference measurements come from [Putnami/bench](https://github.com/Putnami/bench), whose method states the machine and the protocol. A folder here links the campaign it starts from.
- A correction is welcome: open an issue or a pull request with the run that shows it.

## License

[MIT](LICENSE). Each tool or framework used here keeps its own license.
