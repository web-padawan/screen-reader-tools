# screen-reader-tools

This repository is a private Claude Code plugin, its single-plugin marketplace and an npm package of the scripts. `README.md` holds the install and the setup steps. Do not repeat them here or in a skill.

## Layout

- `skills/<reader>-<browser>/SKILL.md`: one skill per pair: `voiceover-safari`, `voiceover-chrome`, `nvda-chrome` and `nvda-firefox`. Each runs `references/workflow.md` with its values.
- `references/`: the files that the skill reads. The next section gives the content of each.
- `src/`: the scripts, in TypeScript. Node strips the types and runs the source as is.
- `src/run-loop.ts`: the run loop that each reader script shares. `src/util.ts` holds the helpers, with Node built-ins only. `src/protocol.ts` holds the exit codes, the ids and the log types, with no import.
- `src/voiceover.ts`, `src/nvda.ts`: the reader scripts. Run them with `--help` for the options. `src/voiceover-profile.ts` holds the VoiceOver options of the run loop.
- `src/safari.ts`: opens the page in the real Safari through AppleScript, for the VoiceOver script.
- `src/probe.ts`: the headless Chrome check of a page. `src/check.ts`: the machine check, with Node built-ins only.
- `src/index.ts`: the entry of the package, with the paths of the scripts. `package.json` gives the other exports.
- `src/wrapper.ts`: the wrapper of a reader script that runs as a child process. A `stop` line on standard input stops the run on each OS.
- `examples/`: scenarios for the native HTML pages in `examples/pages/`, plus two for dev pages of vaadin/web-components, with the phrases of earlier runs. Run them to check a change with both readers.
- `test/`: `node:test` tests of the helpers, and of the run loop with a fake reader, so no test starts a screen reader.

## One home per fact

Put each fact in one file. Link to it from the other files.

| File | Content |
| --- | --- |
| `skills/<reader>-<browser>/SKILL.md` | The values of one pair and the facts of its browser |
| `references/workflow.md` | The workflow and the actions during a run |
| `references/voiceover.md`, `references/nvda.md` | The facts of one reader in all its browsers, with evidence |
| `references/steps.md` | The step tokens and the translation rules |
| `references/scenario.md` | The scenario format and the Results format |
| `references/phrase-log.md` | How Guidepup logs, the capture and the log shape |
| `examples/*.md` | Scenarios and the phrases of their runs |
| `README.md` | Install, setup and troubleshooting, for people |

## Conventions

- Write every markdown file in Simplified Technical English. The global writing-style rule applies.
- Add a lesson about one browser to its pair skill, and a lesson about all browsers of a reader to the reader file. Add the phrases of a run to the Results table of its example.
- Pin `@guidepup/guidepup` and `playwright` to exact versions. A Guidepup update can change the phrase log.
- Use the Guidepup names for the reader data, such as `spokenPhraseLog`, `itemText` and `keyboardCommands`.
- Write TypeScript with erasable syntax only.
- Use an `as const` object and a union type for a set of names. Do not use `enum`.
- Import a relative module with its `.ts` extension.
- Keep `src/check.ts` and its imports on Node built-ins and relative paths only. The check runs before `npm ci`.

## Test loop

1. Run `npm test` and `npm run lint`. The lint script also runs the type check `tsc`.
2. Commit the change.
3. After a change to `exports` or to the build config, install the commit in a test project with a `git+file:` URL.
4. Run `claude plugin update screen-reader-tools@screen-reader-tools`.
5. In a new session, run the skill once on a real page.

## Do not

- Do not commit `node_modules/`, `.omc/`, `logs/` or `dist/`. The `prepare` script emits `dist/` on each install.
- Do not add a `version` field to `plugin.json`. Every commit is a new version.
