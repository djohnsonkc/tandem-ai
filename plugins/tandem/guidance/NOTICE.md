# Third-party design guidance

Tandem bundles short excerpts of the design guides below, so that Codex (the designer) and Claude (the developer) get the same guidance. Each excerpt is pinned to the upstream commit it came from and listed in `registry.json`.

Every excerpt was reviewed by hand before it was bundled. Tandem never downloads, installs or runs anything from these projects.

## Modifications

All three files are condensed excerpts, not full copies. Tandem selected the sections relevant to UI/UX design and review, and shortened and reworded them. It removed:
- tool and script instructions
- persona and role-play instructions
- framework- and library-specific code
- output-format instructions
- rules outside Tandem's UI/UX scope, such as performance and hydration

The original projects are linked below.

## Sources

| File | Source | Commit | License | Copyright |
|---|---|---|---|---|
| `frontend-design.md` | [anthropics/skills, `skills/frontend-design`](https://github.com/anthropics/skills/tree/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/frontend-design) | `e4bb5d9` | Apache License 2.0 ([copy](licenses/anthropic-frontend-design-APACHE-2.0.txt)) | Anthropic (the upstream license file has no copyright line) |
| `web-interface-guidelines.md` | [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines/tree/434b7f91364665f2f733b310ec54809bf8f37937) | `434b7f9` | MIT ([copy](licenses/vercel-web-interface-guidelines-MIT.txt)) | © 2025 Vercel Labs |
| `emil-motion.md` | [emilkowalski/skills, `skills/emil-design-eng`](https://github.com/emilkowalski/skills/tree/64eb3deb9a5fbfa041faf783e0bc3fd635872e9c/skills/emil-design-eng) | `64eb3de` | MIT ([copy](licenses/emil-kowalski-skills-MIT.txt)) | © 2026 Emil Kowalski |

## Adding a source

A new source needs all of the following:
1. A permissive license that allows redistributing modified excerpts, recorded with its exact commit.
2. Excerpts that contain only guidance: no commands, scripts, hooks, persona instructions or network calls.
3. An entry in `registry.json`, a copy of its license under `licenses/`, and a row in the table above.
