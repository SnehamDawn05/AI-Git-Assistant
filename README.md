# AI Git Assistant

## Overview

AI Git Assistant is a powerful, AI-driven platform designed to streamline repository management and code quality assurance. By leveraging advanced LLMs (via OpenRouter), it provides automated insights, documentation generation, and intelligent pull request reviews, helping developers maintain high standards and improve productivity.

## Features

- **Automated Repository Summaries:** Get architectural overviews, interactive Mermaid architecture flowcharts, tech stack analysis, concise per-module explanations, strengths, and suggested improvements for any GitHub repository.
- **Intelligent README Generation:** Automatically generate professional, comprehensive README files complete with an embedded Mermaid architecture flowchart (and a **Markdown / Flowchart** preview toggle in the UI).
- **Pull Request Reviews:** Receive automated, senior-engineer-level feedback on pull requests, focusing on bugs, security, performance, and best practices with full diff + surrounding file context.
- **Smart Context & Map-Reduce Scaling:** Processes small/medium repos in a single pass, large repos via **Selective Context** (prioritizing PR-changed files, configs, entrypoints, and module representatives), and massive repos via **Map-Reduce** with rate-limit-aware retries.
- **Live Progress & Diagnostics:** Tracks real-time progress percentage and stages in the UI, with clear failure messages for users and phase-level diagnostics in worker logs.
- **Caching Layer:** Built-in Redis caching (keyed by commit/PR SHA) ensures fast retrieval of previous analyses.
- **Queue-based Processing:** Robust job management using BullMQ to handle intensive AI analysis tasks asynchronously.

## Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Language:** TypeScript
- **Database:** PostgreSQL with Prisma ORM
- **Authentication:** Better Auth
- **AI Engine:** OpenRouter (free tier via `openrouter/free`)
- **Task Queue:** BullMQ & Redis
- **Styling & Diagrams:** Tailwind CSS, Shadcn UI & Mermaid
- **Monorepo Management:** Turborepo & pnpm

## Folder Structure

- `apps/web`: Next.js frontend application.
- `apps/worker`: Background worker service for processing AI analysis jobs.
- `packages/ai`: Core AI logic, including smart chunking, Selective Context, Map-Reduce fallback, prompting, and OpenRouter LLM integration.

## Workflow

1. **Submit (`POST /api/analyze`):** Authenticates the user via Better Auth, validates the GitHub Repo/PR URL, saves a `PENDING` analysis in PostgreSQL, and enqueues a BullMQ job in Redis.
2. **Cache & Clone:** The worker marks the job `PROCESSING`, checks Redis cache by commit/PR SHA, and on a miss shallow-clones the repo and loads up to 500 prioritized files (plus PR diffs for `REVIEW`).
3. **Context Strategy (`@repo/ai`):**
   - `<= 25,000` estimated tokens → **Single-Pass** over all filtered source files.
   - `> 25,000` tokens → **Selective Context** (`fileTree` + up to `20,000` tokens in 1 LLM call) using mode-aware tier budgeting:
     - `REVIEW`: PR-changed files (forced) → PR directory siblings → configs → entrypoints → round-robin module representatives.
     - `README`: configs → entrypoints → round-robin module representatives.
     - `SUMMARY`: root `README.md` (forced) + configs (up to 15%) → entrypoints (up to 25%) → round-robin module representatives (remaining budget).
   - If selected core/PR files still exceed `25,000` tokens → **Map-Reduce** fallback (`18,000`-token chunks + hierarchical reduction).
4. **Live Updates & Results:** Progress (`percent` + `stage`) is synced to Redis and polled by the UI; completed results are saved to PostgreSQL, cached in Redis, and rendered in `SummaryView` (with Mermaid architecture flowchart), `ReadmeView` (with `Markdown` / `Flowchart` toggle), or `ReviewView`.

```mermaid
flowchart TD
    A["User submits GitHub Repo or PR URL"] --> B["POST /api/analyze (Auth + Validate URL)"]
    B --> C["Save Repository & Analysis (PENDING) in Neon Postgres"]
    C --> D["Enqueue Job in BullMQ (Redis) + Wake Worker"]
    D --> E["Redirect to /analysis/[id] & Poll GET /api/analysis/[id]"]

    D --> F["Worker Picks Up Job -> Status: PROCESSING (5%)"]
    F --> G["Resolve Commit/PR SHA & Check Redis Cache (10%)"]
    G -- "Cache Hit" --> H["Save Cached Result to Postgres (95%)"]
    G -- "Cache Miss" --> I["Shallow Clone Repo (15%) & Load Context <= 500 files (25%)"]

    I --> J{"Analysis Type == REVIEW?"}
    J -- "Yes" --> K["Fetch PR Metadata & Diffs via GitHub API (30%)"]
    J -- "No" --> L["Filter Low-Signal Files & Estimate Tokens (32%)"]
    K --> L

    L --> M{"Estimated Tokens <= 25,000?"}
    M -- "Yes" --> N["Single-Pass: Format All Filtered Files (55%)"]
    M -- "No" --> O["Run Selective Context: fileTree + <= 20,000 Tokens (Mode-Aware Tier Budgets)"]

    O --> P{"Selected Context <= 25,000 Tokens?"}
    P -- "Yes" --> Q["Send Selective Context in 1 LLM Call (55%)"]
    P -- "No" --> R["Map-Reduce Fallback: 18k-Token Chunks (35-80%) -> Hierarchical Reduce (82%)"]

    N --> S["Final OpenRouter LLM Call + JSON/Markdown Parse with Retry (88%)"]
    Q --> S
    R --> S

    S -- "Success" --> T["Save Result to Postgres & Cache in Redis (95%)"]
    T --> H2["Cleanup Temp Repo -> Status: COMPLETED (100%)"]
    H --> U["UI Renders SummaryView (Flowchart) / ReadmeView (Toggle) / ReviewView"]
    H2 --> U

    S -- "Failure" --> V["Save User Error Message in Redis + Log Dev Phase Diagnostics"]
    V --> W["Cleanup Temp Repo -> Status: FAILED"]
    W --> X["UI Displays Friendly Error Message & Try Again"]
```

- `packages/db`: Shared Prisma schema and database client.
- `packages/github`: Utilities for cloning, scanning, and fetching GitHub PR data.
- `packages/queue`: Shared queue definitions and Redis cache logic.

## Installation

1. **Clone the repository:**

   ```bash
   git clone <repository-url>
   cd ai-git-assistant
   ```

2. **Install dependencies:**

   ```bash
   pnpm install
   ```

3. **Environment Variables:**
   Create a `.env` file in the root directory (see `.env.example`) with the following:

   ```env
   DATABASE_URL=...
   REDIS_URL=...
   OPENROUTER_API_KEY=...
   BETTER_AUTH_SECRET=...
   BETTER_AUTH_URL="http://localhost:3000"
   ```

4. **Database Setup:**
   ```bash
   pnpm prisma migrate dev
   ```

## Usage

1. **Start the development environment:**
   ```bash
   pnpm dev
   ```
2. **Access the Dashboard:** Open `http://localhost:3000` to log in and start analyzing your repositories.
3. **Queue Analysis:** Provide a GitHub repository or Pull Request URL in the dashboard to trigger an analysis job.
4. **View Results:** Monitor the status in the "Analysis" section; the UI will automatically update once the worker completes the task.

## Scripts

- `pnpm dev`: Starts the entire monorepo in development mode.
- `pnpm build`: Builds all applications and packages.
- `pnpm lint`: Runs linting across the project.
- `pnpm typecheck`: Runs TypeScript type validation.

## Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository.
2. Create a feature branch (`git checkout -b feature/amazing-feature`).
3. Commit your changes.
4. Push to the branch.
5. Open a Pull Request.

## License

This project is licensed under the ISC License.
