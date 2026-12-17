# AGENTS.md — Bluechip Automations

This monorepo (`bluechip-automations`) houses internal operations and outreach automations built for **Bluechip** (career coaching, resume writing, and LinkedIn profile optimization).

It is intentionally kept separate from the customer-facing `bluechip` web platform monorepo so internal browser/account automation, Google OAuth credentials, and candidate PII stay isolated from production web apps.

## Business Context & Current Focus

- **Primary intake channel:** Candidates send their CVs (`.pdf` / `.docx`) inside **LinkedIn Messages** after receiving outreach.
- **Constraints:**
  - Must operate **hands-free** without paid third-party LinkedIn messaging bridges.
  - Must prioritize **long-term account safety** (real Chrome session, human-like delays, unread-only filtering, circuit breaker on login/checkpoint redirects) over aggressive scraping or raw unofficial API polling.
- **Resume-Processing Pipeline (Active Focus):**
  1. **LinkedIn Chrome Extension (`apps/linkedin-extension`)**: Manifest V3 extension running on a pinned `https://www.linkedin.com/messaging/` tab. Automatically wakes the tab if Chrome lazily unloaded/discarded it, prevents Memory Saver from sleeping it, watches for unread/new messages with CV attachments, fetches the file in-session, and sends it to the local backend.
  2. **Local Node Backend (`apps/server`, upcoming)**: Receives the uploaded resume via HTTP, parses `.pdf`/`.docx`, archives to Google Drive (`Readable` / `Unreadable`), extracts contact email & experience years, calculates tiered INR pricing, generates an AI resume critique via **Groq** (`llama-3.3-70b-versatile`, with template fallback), creates a **Gmail draft** (with service glossary attached), and logs status to Google Sheets.
- **Future-Proofing:** The Chrome Extension talks only to a clean HTTP endpoint (`packages/shared` contracts). Storage/logging adapters in the backend will be swappable if Bluechip later integrates leads/CVs into Supabase or `cmdos`.

## Workspace Layout

- `apps/` — Runnable applications (`linkedin-extension`, upcoming `server`, and future automations)
- `packages/` — Shared TypeScript types, validation, contracts, and reusable integrations
- `.agents/rules/` — Mandatory monorepo and engineering rules
