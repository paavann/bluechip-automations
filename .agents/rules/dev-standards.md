---
trigger: always_on
description: Code quality, modularity, MVC/layered structure, and TypeScript standards for bluechip-automations.
---

# Development & Code Quality Standards (`bluechip-automations`)

**Code quality, readability, and strict separation of concerns are mandatory.** Never dump unrelated logic into a single file.

## 1. Modular Architecture (MVC / Layered Separation)

Every app and package must organize code by **purpose and intent** rather than dumping logic into entrypoints:

- **Entrypoints (`index.ts`)**: Wire listeners/routes/app startup only. Zero business logic.
- **Controllers / Routes (`controllers/`, `routes/`)**: Validate inputs, call services, format HTTP/IPC responses. Never talk directly to raw DBs, external SDKs, or DOM internals.
- **Services (`services/`)**: Core orchestration and business workflows. Keep each service focused on one domain (e.g., `alarm.service.ts`, `download.service.ts`, `critique.service.ts`).
- **Adapters / Readers / Repositories (`adapters/`, `dom/`, `repositories/`)**: Encapsulate external boundaries (LinkedIn DOM selectors, Google Drive/Gmail, AI providers, storage). Swap implementations without rewriting services.
- **Shared / Domain (`packages/*`)**: Pure types, contracts, validation, parsers, and reusable provider clients.

### Boundary Rule for Packages
- **Packages MUST NOT read `process.env` directly.** Apps read and validate environment variables at their startup boundary and pass typed config objects into packages.
- **No deep cross-package imports:** Import only via the package's public `exports` (`@bluechip-automations/shared`, etc.).

## 2. Code Quality & Function Design

- **Single Responsibility:** Each file owns one cohesive concept; each function does one clear job. If a file grows beyond ~150–200 lines or handles multiple concerns, split it.
- **Shallow nesting & early returns:** Prefer guard clauses over deep `if/else` chains.
- **No duplicated logic:** Extract repeated patterns (encoding, retries, validation, CSV escaping, API error handling) into shared helpers or parameterize variants via data/mappings instead of `if/else` branches.
- **Small, readable functions:** Aim for functions under ~40 lines with descriptive names. Comment the non-obvious *why*, never the *what*.

## 3. TypeScript & Error Handling

- **Strict mode stays on:** No `any`, no `@ts-ignore`, and no unsafe type assertions to silence compiler errors. Use `unknown` + narrowing or runtime schema validation at untrusted boundaries (HTTP bodies, Chrome messages, AI JSON output, parsed files).
- **Explicit error handling:** Never swallow errors silently unless intentionally non-fatal (and log/surface meaningful context). Always handle offline/retryable failures explicitly.
- **Async/await only:** Avoid raw `.then()` chains; clean up resources/locks in `try/finally`.

## 4. Provider & Storage Decoupling

- **AI must be provider-agnostic:** Never hardcode a single vendor (e.g. Groq) into business workflows. Route AI calls through a unified provider interface configurable via model/provider/API-key/baseURL.
- **Storage must stay behind adapters:** Keep Drive CSV/PDF/Sheets or future database writes behind typed interfaces so workflows stay portable.

## 5. Verification Before Committing

- Run `pnpm typecheck`, `pnpm lint`, and `pnpm build` from the monorepo root before every commit.
- Never commit broken builds, dead/unused files, `.env`, tokens, or `dist/` artifacts.
