# Agent CRUD

**A full-stack multi-agent workspace where specialized AI agents and interactive CRUD views share one domain layer.**

Manage tasks, notes, and goals through Kanban boards, forms, and search. Or chat with specialized AI agents orchestrated by a router agent. Both interfaces share the same domain services, Zod validation, and persistence layer.

**[Try the Interactive Demo](https://agent-crud.uid4oe.dev)** — interactive client-side multi-agent sandbox hosted on Firebase with no backend or API key required. Chat freely, inspect live routing and tool traces, run the 7-step Auto Demo, or click **Reset demo** in the sidebar footer.

https://github.com/user-attachments/assets/e18241e0-38de-4a57-8937-b9e2c2fad483

---

## Architecture

Agent CRUD uses a **router-and-delegate multi-agent architecture** built on hexagonal domain boundaries. Each domain exposes a dedicated agent with focused tools, domain service validation, and a tailored prompt. Every live turn streams over WebSockets with real-time execution traces and optional Langfuse observability.

```mermaid
graph TD
    User[User Message] --> Router[Router Agent]
    Router -->|intent: task| TaskAgent[TaskAgent\n8 core + 4 cross-domain tools]
    Router -->|intent: note| NoteAgent[NoteAgent\n8 core + 4 cross-domain tools]
    Router -->|intent: goal| GoalAgent[GoalAgent\n8 core + 4 cross-domain tools]
    TaskAgent --> Services[Domain Services\nTaskService · NoteService · GoalService]
    NoteAgent --> Services
    GoalAgent --> Services
    Services --> DB[Drizzle ORM → PostgreSQL 16]
    Router -.->|optional tracing| Langfuse[Langfuse]
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for module boundaries, streaming trace design, and static demo architecture.

### Why Multi-Agent

- **Focused context windows** — Each specialist agent receives only the tools and instructions for its own domain.
- **Intent-based routing** — The Router Agent classifies user intent instead of matching keywords.
- **Scoped cross-domain collaboration** — Each specialist searches other domains and creates companion items for compound prompts. Updates and deletes stay scoped to its own domain.
- **Single source of truth** — Both tRPC procedures and AI tools run through the same domain services. Validation, trimming, tag normalization, and invariants match everywhere.

### Routing Examples

| User prompt | Routed to | Why |
|---|---|---|
| "Add a task to buy milk" | `TaskAgent` | Direct task creation |
| "Note to self: buy milk" | `NoteAgent` | Idiom means record a quick note |
| "My goal is to finish the report by Friday" | `TaskAgent` | Colloquial "goal" describes a single to-do |
| "I want to run a half marathon this year" | `GoalAgent` | Long-term aspiration with milestones |
| "Mark it high priority" | *Previous agent* | Conversational follow-up on the active entity |
| "Create a task AND a note about the Sweden trip" | `TaskAgent` | Primary domain with cross-domain note creation |
| "Don't create a task, just make a note" | `NoteAgent` | Negation resolves to the requested domain |

### Agent Tools

The backend defines **30 unique tools** (24 domain tools + 6 cross-domain helpers). Each specialist agent receives **12 tools** (8 core tools for its own domain + 4 cross-domain search and create helpers):

| Domain | Core tools (8 each) | Cross-domain helpers (4 per agent) |
|---|---|---|
| **Tasks** | `list_tasks`, `get_task_by_id`, `search_tasks`, `get_task_statistics`, `create_task`, `update_task`, `delete_task`, `bulk_update_tasks` | `search_other_notes`, `create_other_note`, `search_other_goals`, `create_other_goal` |
| **Notes** | `list_notes`, `get_note_by_id`, `search_notes`, `get_note_statistics`, `create_note`, `update_note`, `delete_note`, `get_all_tags` | `search_other_tasks`, `create_other_task`, `search_other_goals`, `create_other_goal` |
| **Goals** | `list_goals`, `get_goal_by_id`, `search_goals`, `get_goal_statistics`, `create_goal`, `update_goal`, `delete_goal`, `toggle_milestone` | `search_other_tasks`, `create_other_task`, `search_other_notes`, `create_other_note` |

### Streaming, Routing Badges, Entity Cards, and Trace Inspector

Chat streams over `agent.chatStream` using tRPC WebSockets and ADK `StreamingMode.SSE` in live mode. Static demo mode streams over the same subscription contract through `DemoLink`.

- **Routing pills** — Assistant replies show the active handler (`Tasks`, `Notes`, `Goals`, or `Workspace`) immediately.
- **Interactive entity cards** — Tool results appear as clickable inline cards. Click any card to open the side workspace panel and highlight that item.
- **Routing & Tool Execution Trace** — Assistant messages include a collapsible trace card powered by live `trace` snapshots and persisted `<agent-trace>` metadata. It shows Router intent rationale, delegated specialist (`TaskAgent`, `NoteAgent`, `GoalAgent`, or direct `RouterAgent`), and cross-domain indicators. Each step lists exact scoped tool names (`READ`/`WRITE`) with argument and result summaries.
- **Clean LLM context** — The backend strips `<routing-info>`, `<*-card>`, and `<agent-trace>` tags before history hydration, title generation, and summarization.

### Observability with Langfuse

Langfuse tracing is optional and disabled by default (`LANGFUSE_ENABLED=false`). When enabled, every chat turn records redacted input, output, routing metadata, and latency. Each tool call emits a Langfuse child span with non-blocking asynchronous flushing and graceful shutdown drain. Start PostgreSQL plus the local Langfuse stack with `pnpm infra:observability`, or point `LANGFUSE_BASE_URL` at Langfuse Cloud.

---

## Workspace & Accessibility

- **Keyboard-accessible boards** — Move Tasks, Notes, and Goals across Kanban boards with pointer and keyboard drag-and-drop handles. Update task status and priority inline on task cards, or update any item in its Edit dialog.
- **Rich Markdown notes** — Read clamped plain-text excerpts on Note cards and render full Markdown in the editor Preview tab. Filter notes with category and tag filter dropdowns or clickable card tag pills.
- **Accessible goal progress** — Track milestones with `role="progressbar"` indicators, completion percentages, full-row toggles, and milestone-aware search.
- **Responsive mobile navigation** — Switch views on mobile with a dedicated bottom tab bar (`Chat`, `Tasks`, `Notes`, `Goals`). Auto Demo playback stays non-blocking.
- **Lean initial bundle** — Vite 8 Rolldown splits vendor chunks (`vendor`, `query`, `forms`, `markdown`, `dnd`, `ui`). Workspace panel views and the Markdown renderer load lazily.

---

## Interactive Static Demo Mode

Set `VITE_DEMO_MODE=true` or run `pnpm build:demo` to run the frontend as a self-contained static app:

- **Terminating tRPC Demo Link** — Intercepts all queries, mutations, and `agent.chatStream` subscriptions client-side. No HTTP or WebSocket calls leave the browser.
- **Persistent Client Store** — Seeds relative-date tasks, notes, goals with milestones, and sample conversations in `localStorage`. Click **Reset demo** in the sidebar footer to restore fresh seed data anytime.
- **Full Routing & Trace Parity** — Emits live `trace` snapshots and persisted `<agent-trace>` cards across every routing archetype in this README. Supports direct CRUD, `"Note to self: ..."` idioms, colloquial deadline goals (`TaskAgent`), and aspirational goals (`GoalAgent` with milestones). Handles negations, follow-ups (rename, tag, reschedule), compound cross-domain prompts, unquoted entity updates, statistics, `get_all_tags`, tag filtering, and `search_goals`.
- **Guided & Free-Form Exploration** — Try curated quick-prompt chips or cancel streams cleanly without saving unstreamed text. Run the non-blocking **7-step Auto Demo** with pause, resume, skip, and stop controls.
- **Firebase Hosting Ready** — Includes `firebase.json` with SPA rewrites and immutable asset caching on `packages/frontend/dist`.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 19, Vite 8 (Rolldown), Tailwind CSS, TanStack Query, React Hook Form, Zod v4, dnd-kit |
| **Backend** | Express.js, tRPC v11 (HTTP + WebSocket), Drizzle ORM, PostgreSQL 16, Zod v4 |
| **AI** | Google Gemini via `@google/adk` |
| **Observability** | Langfuse (optional) |
| **Tooling** | pnpm workspaces, TypeScript 5.9, Biome (formatting + import sorting), ESLint 10, Vitest 5 |

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd/Ctrl + K` or `/` | Focus search input |
| `c` | Create a new task, note, goal, or conversation |
| `g` then `c` | Navigate to Chat |
| `g` then `t` | Navigate to Tasks |
| `g` then `n` | Navigate to Notes |
| `g` then `g` | Navigate to Goals |
| `Escape` | Close active dialog |

---

## Getting Started

### Prerequisites

- Node.js 22+
- pnpm 12+ (pinned via `packageManager: pnpm@12.29.0`)
- Docker (for PostgreSQL and optional local Langfuse)
- [Google Gemini API key](https://aistudio.google.com/apikey) (only required for live backend mode)

### Option 1: Try Locally in Static Demo Mode (No Database or API Key)

```bash
git clone https://github.com/uid4oe/agent-crud.git && cd agent-crud
pnpm install
VITE_DEMO_MODE=true pnpm --filter frontend dev
```

Open [http://localhost:5173](http://localhost:5173).

### Option 2: Run the Full Stack Locally

```bash
git clone https://github.com/uid4oe/agent-crud.git && cd agent-crud
pnpm install

# Configure environment
cp .env.example .env
# Add your GEMINI_API_KEY in .env (GEMINI_MODEL defaults to gemini-2.5-flash-lite; .env.example sets GEMINI_ROUTER_MODEL=gemini-2.5-flash, and omitting it falls back to GEMINI_MODEL)

# Start PostgreSQL, push schema, seed sample data, and start servers
pnpm infra:up
pnpm db:push
pnpm db:seed
pnpm dev
```

- Frontend: [http://localhost:5173](http://localhost:5173)
- Backend API & health checks: [http://localhost:3000/health](http://localhost:3000/health)
- Optional local Langfuse UI: run `pnpm infra:observability`, then open [http://localhost:3001](http://localhost:3001) and set `LANGFUSE_ENABLED=true` with your keys in `.env`.
- Optional frontend overrides: copy `packages/frontend/.env.example` to `packages/frontend/.env` to customize `VITE_API_URL` or `VITE_DEMO_MODE`.

### Option 3: Docker Compose (Production Stack)

Stop any local infra containers first (`pnpm infra:down`) so PostgreSQL port `5432` stays free.

```bash
cp .env.example .env
# Set GEMINI_API_KEY in .env
pnpm compose
```

Open [http://localhost:5173](http://localhost:5173). The backend container runs Drizzle migrations automatically on startup against an empty database. Run `pnpm db:seed` against port `5432` if you want sample tasks, notes, and goals. Stop the stack with `pnpm compose:down`.

---

## Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Run backend (`3000`) and frontend (`5173`) dev servers |
| `pnpm build` | Build backend and frontend packages |
| `pnpm build:demo` | Build backend types and static demo frontend bundle (`VITE_DEMO_MODE=true`) |
| `pnpm test` | Run all offline backend and frontend unit tests |
| `pnpm test:integration` | Run live Gemini integration tests (requires `GEMINI_API_KEY`) |
| `pnpm typecheck` | Build backend declarations and run strict TypeScript checks across both packages |
| `pnpm lint` | Run ESLint across both packages |
| `pnpm format` | Format code and sort imports via Biome |
| `pnpm format:check` | Verify formatting and import order without modifying files |
| `pnpm infra:up` | Start local PostgreSQL 16 container and wait until healthy |
| `pnpm infra:observability` | Start PostgreSQL 16 and the optional local Langfuse v3 stack (`langfuse` profile) |
| `pnpm infra:down` | Stop local PostgreSQL and Langfuse containers |
| `pnpm infra:logs` | Follow logs from local infra containers |
| `pnpm compose` / `pnpm compose:down` | Start or stop the full production Docker Compose stack |
| `pnpm db:generate` | Generate Drizzle SQL migrations from `schema.ts` |
| `pnpm db:push` / `pnpm db:migrate` / `pnpm db:seed` / `pnpm db:reset` | Manage Drizzle schema and sample data |

---

## Troubleshooting

- **Backend exits on startup with configuration error:** Confirm `.env` exists in the repo root with valid `DATABASE_URL` and `GEMINI_API_KEY` values. `GEMINI_MODEL` defaults to `gemini-2.5-flash-lite`, `.env.example` and `docker-compose.yml` set `GEMINI_ROUTER_MODEL=gemini-2.5-flash` (omitting it falls back to `GEMINI_MODEL`), and Langfuse keys stay optional unless `LANGFUSE_ENABLED=true`.
- **PostgreSQL connection refused:** Run `pnpm infra:up` and check `docker ps` to confirm Postgres listens on port `5432`.
- **Offline unit tests:** `pnpm test` needs neither PostgreSQL nor `GEMINI_API_KEY`. Use `pnpm test:integration` only for live Gemini tests.
- **Port already in use:** Override backend `PORT` in `.env` or pass `--port <port>` to Vite (`pnpm --filter frontend dev -- --port 4202`). When changing ports, update `CORS_ORIGINS` in `.env` and `VITE_API_URL` in `packages/frontend/.env` (see `packages/frontend/.env.example`).
- **Stale demo data in browser:** Click **Reset demo** in the sidebar footer to restore fresh seed items.

---

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for development setup, testing expectations, and style conventions.

## License

MIT — see [LICENSE](./LICENSE).
