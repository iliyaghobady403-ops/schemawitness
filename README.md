<div align="center">

# schemawitness

**Prove your API change is breaking, with the exact payload that breaks it.**

Free, open-source, 100% client-side JSON Schema & OpenAPI breaking-change prover, plus a strict-mode linter for **OpenAI, Anthropic and Gemini structured outputs**.

[![CI](https://github.com/iliyaghobady403-ops/schemawitness/actions/workflows/ci.yml/badge.svg)](https://github.com/iliyaghobady403-ops/schemawitness/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-fbbf24.svg)](LICENSE)
[![Live Demo](https://img.shields.io/badge/live%20demo-open%20in%20browser-fbbf24?logo=googlechrome&logoColor=black)](https://iliyaghobady403-ops.github.io/schemawitness/)
[![Zero Backend](https://img.shields.io/badge/zero%20backend-100%25%20local-18181b)](#privacy)
[![No dependencies](https://img.shields.io/badge/runtime%20deps-0-18181b)](package.json)

### [▶ Try the live demo →](https://iliyaghobady403-ops.github.io/schemawitness/)

<sub>No sign-up, no upload. Your schemas never leave the browser.</sub>

<img src="docs/screenshots/hero.png" alt="schemawitness comparing user schema v1 and v2: 14 breaking changes, each proven by a witness payload that v1 accepts and v2 rejects" width="100%">

</div>

> Most schema-diff tools tell you a change is "breaking". schemawitness **proves it**: for every breaking change it generates a **witness**, a concrete JSON payload that the old schema accepts and the new one rejects, re-validates it against both versions, and explains the exact reason it fails. In the bundled demo, `user.v1 → user.v2` has **14 breaking changes, all 14 proven**, and each witness fails for its own reason only.

Created by [@qyyur](https://t.me/qyyur).

## Why schemawitness?

"Is this schema change breaking?" usually ends in an argument. A witness ends it: `{"age": 17, "country": "ex"}` was valid yesterday and is rejected today. Paste the witness into a ticket, or export all witnesses as **Vitest, Jest or pytest** regression fixtures.

LLM teams have the same problem with **structured outputs**: a schema that works in one provider fails in another strict mode (`additionalProperties`, every property required, unsupported keywords like `pattern`, `minLength`, `oneOf`, `$ref` cycles…). schemawitness lints one schema against **OpenAI, Anthropic and Gemini** side by side and **auto-fixes** it.

**Free, open-source alternative to** oasdiff / openapi-diff (which report changes without proof), json-schema-diff CLIs, and online "structured output schema validator" pages that upload your schema.

## Features

- 🧪 **Witness payloads for every breaking change**: required properties added, min/max raised or lowered, enum values removed, format/pattern added, type narrowing, uniqueItems, maxItems, additionalProperties: false, previously-unconstrained fields, and more.
- ✅ **Double-checked**: every witness is validated against both versions by a built-in JSON Schema validator. Witnesses are isolated so each one fails **only** for its own change.
- 🧭 **Request vs response direction for OpenAPI 3.x**: tightening a request body breaks clients; *loosening* a response (e.g. a new enum value such as `refunded`) breaks them too. schemawitness compares both directions per operation.
- ✍️ **Live witness editing**: edit any payload and its badge flips between *REJECTED by v2* and *ACCEPTED by v2* as you type.
- 🤖 **LLM structured-output matrix**: OpenAI strict mode, Anthropic tool input schemas and Gemini `responseSchema`, each rule with a reason and a one-click **auto-fix** that keeps the meaning.
- 📤 **Exports**: witness list (JSON), **Vitest / Jest / pytest** fixtures and a Markdown report for your PR.
- 🖥️ **CLI + CI gate**: `schemawitness diff old.json new.json --fail-on-breaking`.
- ⌨️ Keyboard-first, `⌘K` command palette, dark (default) and light themes.

| OpenAPI request/response | LLM provider matrix | Export fixtures |
|---|---|---|
| ![openapi](docs/screenshots/openapi.png) | ![llm](docs/screenshots/llm-matrix.png) | ![export](docs/screenshots/export.png) |

## schemawitness vs. alternatives

| | **schemawitness** | oasdiff / openapi-diff | json-schema-diff CLIs | online strict-mode checkers |
|---|:-:|:-:|:-:|:-:|
| Detects breaking schema changes | ✅ | ✅ | ✅ | ❌ |
| **Concrete witness payload per change** | ✅ | ❌ | ❌ | ❌ |
| Re-validated against both versions | ✅ | ❌ | ❌ | ❌ |
| Request **and** response direction | ✅ | ✅ | ❌ | ❌ |
| Vitest / Jest / pytest fixture export | ✅ | ❌ | ❌ | ❌ |
| OpenAI + Anthropic + Gemini structured-output lint | ✅ | ❌ | ❌ | usually 1 provider |
| Auto-fix for strict mode | ✅ | ❌ | ❌ | partly |
| Runs offline, nothing uploaded | ✅ | ✅ | ✅ | ❌ |

## Quick start

**Browser:** open **https://iliyaghobady403-ops.github.io/schemawitness/**, paste the old and new schema (JSON Schema or OpenAPI 3.x JSON), and read the witnesses.

**Local studio (Node 20+):**

~~~bash
npx github:iliyaghobady403-ops/schemawitness            # opens http://localhost:4175
~~~

**Terminal & CI:**

~~~bash
npx github:iliyaghobady403-ops/schemawitness diff old.json new.json                    # human report
npx github:iliyaghobady403-ops/schemawitness diff old.json new.json --md > SCHEMA.md    # PR comment
npx github:iliyaghobady403-ops/schemawitness diff old.json new.json --vitest > witnesses.test.js
npx github:iliyaghobady403-ops/schemawitness diff old.json new.json --pytest > test_witnesses.py
npx github:iliyaghobady403-ops/schemawitness diff old.json new.json --fail-on-breaking  # CI gate (exit 1)
npx github:iliyaghobady403-ops/schemawitness lint schema.json --provider openai --fix   # strict-mode fix
npx github:iliyaghobady403-ops/schemawitness demo
~~~

Example files live in [`examples/`](examples).

## Keyboard shortcuts

| Key | Action |
|---|---|
| `1` `2` `3` | Load the JSON Schema / OpenAPI / LLM-schema samples |
| `b` | Breaking changes & witnesses |
| `m` | LLM provider matrix |
| `x` | Export fixtures & report |
| `w` | Swap old ↔ new |
| `t` | Toggle dark / light |
| `Esc` | Leave an editor (so shortcuts work again) |
| `⌘K` / `Ctrl+K` | Command palette |
| `?` | Shortcut help |

## FAQ

**How do I know if a JSON Schema change is breaking?**
Paste both versions. Every breaking change comes with a witness payload that v1 accepts and v2 rejects. If no witness can be found, the change is reported as compatible.

**Does it support OpenAPI?**
Yes, OpenAPI 3.x JSON. Request bodies and parameters are checked as "old clients must still be accepted"; responses are checked in the opposite direction ("new responses must still be readable by old clients").

**Why does my schema fail in OpenAI strict mode but work in Gemini?**
Each provider supports a different subset of JSON Schema. The LLM matrix shows every rule per provider with a reason, and *Auto-fix* rewrites the schema (e.g. adds `additionalProperties: false`, marks all properties required with nullable types, moves unsupported constraints into `description`).

**Which JSON Schema features are covered?**
type (including unions and null), properties, required, additionalProperties, enum/const, min/max/exclusive, multipleOf, minLength/maxLength, pattern, format (email, uri, date, date-time, uuid…), items, minItems/maxItems, uniqueItems, local `$ref`, allOf/anyOf/oneOf (basic), nullable.

<a id="privacy"></a>**Is my schema uploaded?**
No. It is a static page with no backend, no analytics and no network calls. The CLI is offline as well.

**Can I use it in CI?**
Yes: `--fail-on-breaking` exits 1 when a proven breaking change exists, and `--md` produces a report for a PR comment.

## Development

~~~bash
npm install        # dev-only: playwright-core for the UI smoke test
npm test           # node --test unit tests + headless Chromium UI smoke test
npm start          # local studio
~~~

Zero build step: plain ES modules served as-is (`index.html` at the repo root, deployed with GitHub Pages).

## License

MIT © 2026 [@qyyur](https://t.me/qyyur)

---

<div align="center">

Created by **[@qyyur](https://t.me/qyyur)** · Built by [@qyyur](https://t.me/qyyur) · If schemawitness saved you an argument, ⭐ the repo.

</div>
