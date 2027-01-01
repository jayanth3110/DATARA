# Datara

**Storage setup** Read [Backup and Supabase cutover](MIGRATION.md) before starting. New JSON installations require an explicit one-time `DATARA_INIT_EMPTY=true`. Keep it disabled for existing installations.

**AI-Assisted Business Intelligence & Deterministic Data Analytics SaaS**

[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111827)](https://react.dev/)
[![Express](https://img.shields.io/badge/Express-4.21-0F172A?logo=express&logoColor=white)](https://expressjs.com/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Google GenAI](https://img.shields.io/badge/Gemini_SDK-@google/genai-059669)](https://ai.google.dev/)
[![License](https://img.shields.io/badge/License-Unspecified-64748B)](#license)

Datara transforms CSV, Excel (`.xlsx` / `.xls`), and JSON datasets into business intelligence through automated data profiling, non-destructive cleaning, deterministic KPI calculations, interactive dashboards, statistical diagnostics, and AI-grounded narrative insights.

---

## Product Overview

Many analytics tools delegate numerical calculations directly to large language models, introducing hallucination risk. Datara separates **deterministic computation** from **AI interpretation**:

1. **Deterministic Analytics Engine (`Datara Deterministic Engine v1.0`)** executes all aggregations, data quality scoring, Pearson correlations, Z-score anomaly checks, KPI goal tracking, and OLS time-series forecasts in TypeScript.
2. **Server-Side Gemini Narrative Layer (`@google/genai`)** interprets only verified engine outputs to generate plain-language answers, anomaly investigation notes, and structured 6-section executive stories—and automatically falls back to verified deterministic results if the AI service is unconfigured or quota-limited.
3. **Multi-User Isolation & Governance** gives every newly registered user a clean, private workspace completely isolated from Demo Mode, backed by role-based access control (RBAC), optional AES-256-GCM encryption at rest, SHA-256-verified backups, and a Platform Owner console.

---

## Key Features

### Data Foundation
- **Multi-Format Ingestion:** Parses `.csv` (PapaParse), `.xlsx` / `.xls` multi-sheet workbooks (SheetJS `xlsx`), and structured `.json` arrays (up to 15 MB, 100,000 rows and 200 columns per file, subject to a 25 MB expanded request limit).
- **Schema & Type Inference:** Automatically detects `number`, `string`, `date`, and `boolean` columns, deduplicates headers, and strips prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
- **Automated Profiling & Data Quality Scoring:** Computes column-level distributions (min, max, mean, median, standard deviation, variance, Q1/Q3, histograms, categorical top/bottom values, date ranges) and a weighted 5-dimension Data Quality score (`completeness`, `validity`, `consistency`, `uniqueness`, `freshness`).
- **Non-Destructive Data Cleaning:** Preserves original dataset snapshots (`originalRows` / `originalColumns`) alongside cleaned views (`cleanedRows`) with a recorded operation log (`fill_missing`, `remove_duplicates`, `trim_whitespace`, `standardize_case`, `rename_column`, `cast_type`, `remove_empty_rows`, `remove_empty_columns`, `normalize_dates`, `filter_rows`).

### Business Intelligence & Diagnostics
- **Deterministic KPI Engine & Goals:** Auto-generates starter KPIs on dataset import and supports custom KPIs with `sum`, `count`, `avg`, `min`, `max`, `median`, `stddev`, `variance`, and `distinct_count` aggregations, filters, formatting (`number`, `currency`, `percent`, `compact`), and target-vs-actual goal tracking.
- **Interactive Dashboard Builder & Public Read-Only Sharing:** Builds multi-widget dashboards with KPI tiles and interactive SVG charts (`bar`, `line`, `area`, `pie`, `scatter`, `forecast`), plus revocable read-only share links (`/api/shared/:token`) that strip owner identifiers and raw pre-cleaning snapshots.
- **AI Data Analyst:** Combines deterministic query intent routing (`data_quality`, `anomaly`, `correlation`, `forecast`, `trend`, `group_by`, `summary`, `aggregation`) with server-side Gemini commentary (`Quick Answer`, `Analysis`, `Deep Analysis`), interactive charts/tables, follow-up suggestions, and full calculation provenance.
- **Statistical Diagnostics & Planning:**
  - Z-score anomaly detection (`|z| >= 2.2`) with optional Gemini investigation explanations.
  - Evidence-backed deterministic recommendations tied to quality, anomaly, and goal findings.
  - Ordinary Least Squares (OLS) time-series forecasting with 95% confidence bounds.
  - What-If scenario simulator and segment/period comparison tools.

### Executive Reporting, Workspaces & Governance
- **Executive Story & Exports:** Generates 6-section executive dashboard narratives (`Executive Summary`, `What Happened`, `Key Drivers`, `Risks & Anomalies`, `Outlook`, `Recommended Actions`), exports formula-injection-safe (`CWE-1236`) CSV/XLSX/JSON files, generates multi-page executive PDF reports via `jsPDF`, and runs scheduled reports in the app.
- **Multi-User Workspaces & RBAC:** Enforces workspace membership and roles (`OWNER`, `ADMIN`, `EDITOR`, `VIEWER`), invitation token workflows, workspace plan quotas (`Free`, `Pro`, `Business`), and strictly isolated read-only Demo Mode (`ws_datara_exec`).
- **Personalized Session Greetings:** Greets authenticated users using their configured IANA timezone (`Good morning`, `Good afternoon`, `Good evening`) and detects first-time onboarding vs returning sessions.
- **Platform Owner Governance Console:** Backend-authorized admin view for user/workspace inventory, read-only dashboard inspection, account suspension/activation, encrypted backup creation/verification/restore, immutable audit logs, and sanitized server error logs.

---

## Screenshots

> **Note:** Full UI screenshots are not yet committed to this repository. Replace the placeholders below with captured screenshots stored under a dedicated directory (for example, `docs/screenshots/`) when ready.

| View | Status | Placeholder |
|---|---|---|
| Landing & Auth Experience | Pending capture | `<!-- ![Datara Landing & Sign In](docs/screenshots/landing-auth.png) -->` |
| Datasets, Profiling & Cleaning | Pending capture | `<!-- ![Datara Datasets & Profiling](docs/screenshots/datasets-profiling.png) -->` |
| Interactive Dashboard & AI Analyst | Pending capture | `<!-- ![Datara Dashboard & AI Analyst](docs/screenshots/dashboard-ai-analyst.png) -->` |
| Platform Owner Console | Pending capture | `<!-- ![Datara Platform Owner Console](docs/screenshots/platform-owner-console.png) -->` |

---

## Technology Stack

Verified from `package.json` and source files:

| Layer | Technologies |
|---|---|
| **Frontend** | React `19.0.1`, TypeScript `~7.0.2`, Vite `^8.3.0`, `@vitejs/plugin-react` `^6.1.1` |
| **Styling & UI** | Tailwind CSS `^4.3.3` (`@tailwindcss/vite`), `lucide-react` `^0.546.0`, `motion` `^12.23.24` |
| **Parsing & Exports** | `papaparse` `^5.7.1`, `xlsx` `^0.18.5` (SheetJS), `jspdf` `^4.2.1` |
| **Backend** | Node.js, Express `^4.21.2`, `tsx` `^4.21.0`, `dotenv` `^17.2.3` |
| **AI SDK** | `@google/genai` `^3.7.0` (`gemini-4-hydrogen` primary, `gemini-3.1-flash-lite` fallback) |
| **Security & Crypto** | Node built-in `node:crypto` (AES-256-GCM, `scrypt`, `timingSafeEqual`, SHA-256) |
| **Storage** | PostgreSQL or atomic JSON file persistence (`data/datara-store.json`, `data/datara-sessions.json`, `data/backups/`) |

---

## System Architecture

```text
+-----------------------------------------------------------------------+
|                         Frontend (React + Vite)                       |
|  - Lazy-loaded feature views & interactive SVG chart renderer         |
|  - Client-side CSV / XLSX / XLS / JSON parsing & PDF/CSV/XLSX exports |
|  - Shared Analytics Engine (`src/engine/analyticsEngine.ts`)          |
|  - Typed REST client (`src/services/apiClient.ts`) w/ CSRF header     |
+-----------------------------------+-----------------------------------+
                                    | HTTPS / JSON (`/api/*`)
+-----------------------------------v-----------------------------------+
|                     Backend Server (`server.ts`)                      |
|  - Express API + Vite dev middleware (dev) / `dist/` SPA (prod)       |
|  - Session Auth (`HttpOnly; Secure; SameSite=None` cookie + Bearer)   |
|  - Sliding-window rate limiters, login lockout, security headers      |
|  - Workspace RBAC (`requireWorkspacePermission`) & Owner Console RBAC |
|  - Shared Deterministic Engine (`src/engine/analyticsEngine.ts`)      |
+-----------+-----------------------+-----------------------+-----------+
            |                       |                       |
            v                       v                       v
+-------------------+   +-----------------------+   +-------------------+
|   Gemini AI API   |   |  Encrypted File Store |   |  Backup Manager   |
|  (@google/genai)  |   |  (`server/security`)  |   | (`backupManager`) |
| - Narrative only  |   | - AES-256-GCM at rest |   | - 15m auto + API  |
| - Timeout & retry |   | - Atomic temp+rename  |   | - SHA-256 verify  |
| - Fallback model  |   | - SHA-256 session map |   | - 15-file pruning |
+-------------------+   +-----------------------+   +-------------------+
```

- **Frontend (`src/`):** Single-page application mounted at `index.html` -> `src/main.tsx` -> `src/App.tsx`, wrapped in `ErrorBoundary` components and lazy-loading workspace views for datasets, profiling, cleaning, KPIs, dashboards, AI analyst, diagnostics, reporting, workspace RBAC, and the Platform Owner console.
- **Backend (`server.ts`):** Unified Node/Express server (`tsx server.ts`) binding `0.0.0.0:${PORT}` (default `3000`). In development (`NODE_ENV !== 'production'`), it mounts `vite.middlewares`; in production (`NODE_ENV === 'production'`), it serves the compiled `dist/` bundle.
- **Analytics Engine (`src/engine/analyticsEngine.ts`):** Shared between client views and backend routes (`/api/datasets`, `/api/ai/analyst`, `/api/ai/generate-story`) so profiling, data quality scores, KPI values, anomaly scans, correlations, and OLS forecasts stay deterministic.
- **Storage & Backups (`server/security.ts`, `server/backupManager.ts`):** Persists workspace entities to `data/datara-store.json` and hashed session records to `data/datara-sessions.json` using atomic write-then-rename. Automatically snapshots the store every 15 minutes, before restores, and on Platform Owner manual backup requests, retaining up to 15 snapshots in `data/backups/`.
- **AI Integration (`server.ts`):** When answering `/api/ai/analyst`, `/api/ai/explain-anomaly`, or `/api/ai/generate-story`, the backend executes deterministic calculations first, sends only verified aggregates and schemas to Gemini (`gemini-4-hydrogen`, falling back to `gemini-3.1-flash-lite` on transient errors or quota exhaustion), and enforces a 12-second timeout per attempt.

---

## Project Directory Structure

```text
.
├── .env.example                    # Environment variable template (placeholders only)
├── .gitignore                      # Ignores node_modules/, dist/, data/, .env*
├── bun.lock                        # Dependency lockfile
├── index.html                      # SPA HTML entry point & OpenGraph metadata
├── metadata.json                   # AI Studio app metadata & server Gemini capability
├── package.json                    # Scripts and dependencies
├── tsconfig.json                   # TypeScript compiler configuration
├── vite.config.ts                  # Vite & Tailwind v4 configuration
├── server.ts                       # Express API server, auth, RBAC, AI orchestration, store
├── server/
│   ├── backupManager.ts            # Encrypted/checksummed backup snapshots, verify & restore
│   └── security.ts                 # AES-256-GCM helpers, rate limiters, headers, sanitization
├── public/
│   └── assets/aistudio/            # Static public assets
├── src/
│   ├── App.tsx                     # Main router shell, navigation, auth state, greeting
│   ├── index.css                   # Global styles & Tailwind CSS entry
│   ├── main.tsx                    # React root with top-level ErrorBoundary
│   ├── assets/images/              # Bundled visual assets
│   ├── components/                 # Reusable UI & SVG charts (`DataraChart`, `KpiTile`, etc.)
│   ├── engine/
│   │   ├── analyticsEngine.ts      # Deterministic profiling, quality, KPI, forecast & anomaly engine
│   │   └── seedData.ts             # Isolated read-only Demo Workspace seed builder
│   ├── hooks/
│   │   └── useCountUp.ts           # Numeric count-up animation hook
│   ├── services/
│   │   └── apiClient.ts            # Typed frontend API client
│   ├── types/
│   │   └── datara.ts               # Shared TypeScript domain interfaces
│   ├── utils/
│   │   ├── exportHelpers.ts        # CWE-1236 safe CSV/XLSX/JSON exports & jsPDF executive reports
│   │   ├── fileParsers.ts          # CSV, XLSX/XLS, and JSON client file parsers
│   │   └── greeting.ts             # Timezone-normalized personalized greeting helper
│   └── views/                      # Feature views (Datasets, Profiling, Cleaning, KPI, Dashboard,
│                                   # AIAnalyst, Anomalies, AdvancedAnalytics, StoryReports,
│                                   # WorkspaceAccount, Marketing, PlatformAdmin)
└── tests/
    └── verify.ts                   # End-to-end API, security, isolation, backup & load tests
```

---

## Getting Started

### Prerequisites
- **Node.js** `20+` (recommended `22+`; `@types/node` targets `^22.14.0`)
- **Package manager:** **Bun** (lockfile `bun.lock` is committed) or **npm**
- A **Google Gemini API key** (optional for remote narratives only)

### 1. Clone the Repository

```bash
git clone <your-repository-url>
cd <repository-directory>
```

### 2. Install Dependencies

Using Bun (matches `bun.lock`):

```bash
bun install
```

Or using npm:

```bash
npm install
```

### 3. Configure Environment Variables

Copy `.env.example` to `.env` (gitignored via `.gitignore`) and fill in values as needed:

```bash
cp .env.example .env
```

Generate a strong `DATA_ENCRYPTION_KEY` (recommended 64-char hex):

```bash
openssl rand -hex 32
```

### 4. Start the Development Server

```bash
npm run dev
```

This runs `tsx server.ts`, starting the Express API and Vite middleware together on `http://localhost:3000`.

---

## Environment Variable Reference

| Variable | Requirement | Purpose & Behavior |
|---|---|---|
| `GEMINI_API_KEY` | Optional with `DATARA_EXTERNAL_AI=true` | Enables server-side Gemini calls (`@google/genai`) for AI Data Analyst narratives, anomaly explanations, and Executive Stories. Never exposed to browser bundles. If unset or set to `MY_GEMINI_API_KEY`, deterministic analytics continue working and AI requests surface a configuration warning. |
| `APP_URL` | **Injected in AI Studio / Optional locally** | Hosting URL where the applet runs (injected automatically by AI Studio / Cloud Run). |
| `PLATFORM_OWNER_EMAIL` | **Optional (Recommended for production)** | Email address automatically granted `PLATFORM_OWNER` privileges for the global Admin Console. If omitted, a first claim requires PLATFORM_OWNER_SETUP_KEY. |
| `DATA_ENCRYPTION_KEY` | **Recommended for production** *(Optional locally)* | Secret string of **16+ characters** (recommended: 32 random bytes / 64 hex chars via `openssl rand -hex 32`), derived via `scrypt` into a 256-bit AES-256-GCM key. Encrypts `datara-store.json`, `datara-sessions.json`, and `*.enc.json` backups at rest. Legacy plaintext stores auto-encrypt on startup once configured. |
| `SMTP_WEBHOOK_URL` | **Optional** | HTTPS webhook URL for delivering 6-digit Email OTP login codes. Standard password registration and sign-in work normally without it; when omitted, Email OTP endpoints return HTTP `503` gracefully (`otpEmailAvailable: false`). |

**Additional optional server variables supported in `server.ts`:**
- `PORT` (default: `3000`) — HTTP listen port.
- `DATARA_DATA_DIR` (default: `./data`) — Directory for store, session snapshots, and backups.
- `PLATFORM_OWNER_SETUP_KEY` — Secret required during one-time `/api/platform-owner/claim` when `PLATFORM_OWNER_EMAIL` is unset.
- `NODE_ENV` — Set to `production` to serve static `dist/` instead of Vite dev middleware.
- `ALLOW_TEST_OTP_PREVIEW` — Test-only flag (`"true"`) used in isolated verification when testing OTP code issuance without an external webhook.

---

## Security

Only controls verified directly in `server.ts`, `server/security.ts`, `server/backupManager.ts`, and `src/utils/exportHelpers.ts` are listed below:

- **AES-256-GCM Encryption at Rest:** When `DATA_ENCRYPTION_KEY` (`>= 16` chars) is configured, `server/security.ts` derives a cached 32-byte key via `crypto.scryptSync` and writes `datara-store.json`, `datara-sessions.json`, and backup files inside `aes-256-gcm` envelopes (`iv`, `tag`, `ciphertext`). If an encrypted store exists on disk without a valid key, startup fails closed rather than overwriting data.
- **Server-Side Secret Handling:** `GEMINI_API_KEY`, `DATA_ENCRYPTION_KEY`, `PLATFORM_OWNER_EMAIL`, and `SMTP_WEBHOOK_URL` are read exclusively on the backend. `sanitizePublicError()` strips server file paths and any `AIza...` key strings before returning errors to clients, and `vite.config.ts` does not inject server secrets into frontend bundles.
- **Authentication & Session Hardening:**
  - Passwords use per-user 16-byte random salts with 64-byte `crypto.scryptSync` hashes verified via `crypto.timingSafeEqual`.
  - Session tokens are 256-bit random values stored on disk as SHA-256 hashes with a 7-day TTL (`HttpOnly; Secure; SameSite=None; Partitioned` cookie or `Bearer` token).
  - Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) enforce origin/host matching or the `X-Requested-With: DataraClient` header.
  - Auth, OTP, and AI endpoints enforce in-memory sliding-window rate limiters (`429 Retry-After`), and 5 consecutive failed logins trigger a 5-minute account login lockout.
  - Security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Permitted-Cross-Domain-Policies`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`) are applied to all responses, and `X-Powered-By` is disabled.
- **Workspace & User Isolation:**
  - Newly registered accounts start with an empty private workspace containing zero demo datasets or sample members.
  - Demo accounts (`ws_datara_exec`) are blocked from real workspaces, claiming Platform Owner privileges, or accepting workspace invitations; real accounts are blocked from accessing the Demo Workspace (`403`).
  - `POST /api/workspace/:workspaceId/sync` rejects cross-workspace `datasetId` references (`403`) and logs suspicious attempts.
  - Public shared dashboard links (`/api/shared/:token`) redact `ownerId`, `ownerName`, `originalRows`, `originalColumns`, and `cleaningHistory`.
- **Platform Owner Authorization & Audit Trail:** All `/api/admin/*` endpoints enforce `requirePlatformOwner()` on the backend, prevent suspending the Platform Owner, revoke sessions immediately when suspending a user, and record administrative actions in `auditLogs`.
- **Backup Integrity & Input/Export Safety:** Backups record SHA-256 checksums, enforce path-traversal checks (`path.basename` + prefix check), validate schemas on dry-run verify/restore, and create a `pre-restore-safety` snapshot before restoring. Dataset ingestion strips prototype-pollution keys, and CSV/XLSX exports neutralize formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).

---

## Testing & Verification

All commands below match `package.json`:

1. **TypeScript Type Check (`lint`):**

   ```bash
   npm run lint
   ```

   Runs `tsc --noEmit`.

2. **End-to-End Integration, Security & Concurrency Suite (`test`):**

   ```bash
   npm test
   ```

   Runs `tsx tests/verify.ts`, which spawns an isolated server on a temporary directory (`DATARA_DATA_DIR`) and ephemeral port to verify:
   - Unauthenticated `401` and cross-tenant `403` enforcement
   - Clean new-user workspace creation (no demo data leakage)
   - Session persistence across logout and login
   - Demo vs real user isolation
   - Platform Owner recognition, role enforcement, and audit logging
   - AES-256-GCM encrypted storage and backup verify/restore
   - Fail-closed OTP `503` behavior when `SMTP_WEBHOOK_URL` is absent
   - Timezone-normalized greeting logic
   - Concurrent HTTP load behavior

3. **Production Client Build:**

   ```bash
   npm run build
   ```

   Compiles the Vite production bundle into `dist/`.

---

## Deployment

Datara is structured for **Google AI Studio / Cloud Run** or any Node.js container host running a single Express service on port `3000` (or `$PORT`):

1. **Build frontend assets:**
   ```bash
   npm run build
   ```
2. **Start the production server:**
   ```bash
   NODE_ENV=production npm start
   ```
   (`npm start` runs `tsx server.ts`, serving both `/api/*` and the static `dist/` SPA on `0.0.0.0:${PORT}`.)
3. **Configure Secrets (AI Studio Secrets / Cloud Run Env Vars):**
   - Set `DATA_ENCRYPTION_KEY` and `PLATFORM_OWNER_EMAIL`. Leave `DATARA_EXTERNAL_AI=false` for local calculations.
   - Leave `SMTP_WEBHOOK_URL` unset unless you connect an HTTPS email webhook for OTP login.
4. **Health Check:**
   - Query `GET /api/health` to verify `{ ok: true, encryptionAtRest, otpEmailAvailable, platformOwnerConfigured, aiConfigured }` without exposing secret values.
5. **Storage Persistence Note:**
   - In JSON mode Datara stores state and backups on the local filesystem (`DATARA_DATA_DIR`, default `./data`). In ephemeral/scale-to-zero Cloud Run revisions without a mounted persistent volume, local filesystem writes do not persist across container replacements.

---

## Current Project Status

Datara is an active full-stack BI & analytics application with a working React 19 frontend, Express backend, shared deterministic calculation engine, server-side Gemini integration, AES-256-GCM at-rest file encryption, backup verification/restoration, and end-to-end verification suite (`npm run lint`, `npm run build`, and `npm test` all wired to `package.json`). Its current persistence tier is single-instance file-backed JSON storage (`data/`).

---

## Roadmap

### Implemented
- [x] CSV, XLSX/XLS, and JSON ingestion with type inference and prototype-pollution sanitization
- [x] Automated column profiling, 5-dimension Data Quality scoring, and non-destructive cleaning history
- [x] Deterministic KPI Engine, KPI Goals, Z-score anomaly detection, OLS forecasting, correlations, and What-If scenarios
- [x] Interactive dashboard builder with SVG charts and redacted public read-only share links
- [x] Server-side Gemini AI Data Analyst, anomaly explanations, and 6-section Executive Stories with deterministic fallback
- [x] Safe CSV/XLSX/JSON exports (`CWE-1236`) and executive PDF export (`jsPDF`)
- [x] Scrypt auth, RBAC, clean onboarding workspaces, isolated Demo Mode, and Platform Owner Console
- [x] AES-256-GCM at-rest encryption and SHA-256-verified backup/restore

### Planned
- [ ] Move remaining in-memory OTP and login throttling state to shared storage before multi-instance scaling
- [ ] Optional email delivery for scheduled reports
- [ ] File streaming beyond the 15 MB input limit
- [ ] Additional SSO / OAuth login providers
- [ ] Repository `LICENSE` selection and automated CI workflow

---

## Local operation

Keep `DATARA_EXTERNAL_AI=false` for local analyst answers, anomaly explanations and six-section stories. Only enable remote narratives after reviewing provider charges and data sharing. Leave the optional SMTP webhook unset to avoid outbound email.

New schedules run at midnight UTC daily, on Mondays or on the first of the month. Existing manual schedules require **Enable**. The server checks once per minute while running. After downtime it produces one current snapshot per overdue schedule. **Run Now** leaves the next run unchanged. Reports and notifications stay in the workspace. Pause schedules when you no longer need new snapshots.

The CSV reader decodes the file into memory and parses the text in chunks. Check the preview before saving. Split files that exceed the input, row, column or expanded request limit. Flatten nested JSON before importing. A dataset import is separate from restoring a complete database. Follow [the recovery guide](MIGRATION.md) for full archives.

## Contributing

1. Fork the repository and create a feature branch from `main`.
2. Install dependencies (`bun install` or `npm install`) and copy `.env.example` to `.env` for local testing.
3. Keep all analytics math deterministic inside `src/engine/analyticsEngine.ts`—never rely on LLM output for numerical calculations, and never expose server secrets to `src/`.
4. Run all verification checks before opening a pull request:
   ```bash
   npm run lint
   npm test
   npm run test:storage
   npm run build
   ```
5. Do not commit `.env` files, API keys, or contents of `data/`.

---

## License

No license has been specified for this repository (`LICENSE` file is not present). All rights remain reserved by the repository author unless a license is added.
