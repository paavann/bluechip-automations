---
trigger: always_on
description: Strict pnpm monorepo rules, dependency boundaries, and workflow standards for bluechip-automations.
---

# Monorepo Standards (`bluechip-automations`)

**MUST / NEVER are hard rules.** Stop and report if a task conflicts with these rules rather than silently working around them.

## 1. Package Manager & Workspace Rules
- **Use `pnpm` only** (`pnpm@10.31.0`, Node `>=22.0.0`). Never run `npm` or `yarn`, and never commit `package-lock.json` or `yarn.lock`.
- **Commit `pnpm-lock.yaml`** alongside any `package.json` changes. Never hand-edit the lockfile.
- **No hoisting hacks:** Never use `shamefully-hoist` or rely on undeclared root/sibling dependencies. Every workspace must explicitly declare every package it imports in its own `package.json`.
- **Internal packages:** Link workspace packages using `"workspace:*"` (e.g. `"@bluechip-automations/shared": "workspace:*"`).
- **Tooling placement:** Only monorepo-wide dev tools (e.g. `typescript`, `prettier`) belong in the root `package.json`. Runtime and app-specific build dependencies belong in the specific `apps/*` or `packages/*` `package.json`.

## 2. Directory Layout & Layering
- **`apps/*`**: Deployable or runnable entrypoints (Chrome extensions, local servers, workers). Apps must stay thin and compose from `packages/*`.
- **`packages/*`**: Reusable domain logic, shared TypeScript types/schemas, API contracts, and shared integration clients (Google APIs, AI clients, logging).
- **One-way dependency flow:**
  - `apps/*` → `packages/*` (allowed)
  - Higher-level `packages/*` → lower-level `packages/*` (allowed, no cycles)
  - `packages/*` → `apps/*` (**FORBIDDEN**)
  - `apps/*` → `apps/*` (**FORBIDDEN**)
- **Public API boundary:** Every package under `packages/*` must expose its public surface via `"exports"` in `package.json`. Never import deep internal paths across workspace boundaries.
- **No duplicate logic:** Shared types, validation, constants, and client wrappers belong in `packages/*`, never copied across apps.

## 3. Code Quality & Extension Build Rules
- **TypeScript everywhere:** Strict TypeScript (`strict: true`) across all apps and packages. Keep shared types free of browser-only (`chrome.*`) or Node-only (`fs`, `path`) globals so they run in both Chrome extensions and Node backends.
- **Chrome Extensions (Manifest V3 only):**
  - Must build into a flat, self-contained `dist/` folder (no symlinks pointing into `node_modules/.pnpm`) so `chrome://extensions` **Load unpacked** works cleanly.
  - Never use MV2 APIs, inline `<script>`/`onclick` handlers, or global mutable variables in service workers (persist state in `chrome.storage`).
- **Adapters at boundaries:** Keep storage/CRM/email targets (Google Drive, Gmail, Google Sheets, or future Supabase) behind clean adapter interfaces so core business logic stays decoupled.

## 4. Git & Hygiene
- **Commit after each completed task** with a clear, scoped commit message.
- **Never commit secrets or runtime state:** `.env`, OAuth tokens (`google_token.json`), service account keys, `auth_state.json`, downloaded resumes, or `dist/` / `node_modules/`.
