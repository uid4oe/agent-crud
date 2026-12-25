# Architecture

Agent CRUD is a TypeScript pnpm monorepo composed of `packages/backend` and `packages/frontend`. Both packages share end-to-end static type safety through tRPC v11 and Zod v4.

## Monorepo Layout

```text
packages/
├── backend/
│   ├── drizzle/                  # Generated SQL migrations
│   └── src/
│       ├── domain/               # Pure entities, ports, services, errors, shared helpers
│       └── infrastructure/       # Drizzle repos, ADK agents/tools, tRPC routers, middleware, health
└── frontend/
    ├── public/                   # Brand SVG favicon, OG image, web manifest, and robots.txt
    └── src/
        ├── app/                  # React Query/tRPC providers and lazy-loaded router
        ├── components/           # Chat, Tasks, Notes, Goals, Layout, Shared, Feedback, UI
        ├── config/               # Frontend env config, constants, and demo prompts
        ├── demo/                 # Self-contained static demo store, agent engine, tRPC demo link
        ├── hooks/                # Domain CRUD hooks, streaming chat, demo auto-driver, shortcuts
        ├── lib/                  # tRPC client, message/card/trace parser, Zod schemas, utilities
        ├── pages/                # Route pages
        └── types/                # Shared frontend view and entity types
```

## Backend Architecture

The backend enforces hexagonal (ports-and-adapters) separation:

- **`domain/`** — Holds entities, value types, typed `AppError` subclasses, repository ports, and domain services (`TaskService`, `NoteService`, `GoalService`, `ConversationService`). Pure helpers and shared types live under `domain/shared/` (`async-queue.ts`, `date.ts`, `pagination.ts`, `protocol-tags.ts`, `redact.ts`, `tags.ts`, `types.ts`). Domain files never import Express, Drizzle, Langfuse, or AI SDK packages.
- **`infrastructure/adapters/persistence/drizzle/`** — Implements repository ports on PostgreSQL 16 with Drizzle ORM. Supports parameterized JSONB tag queries, escaped `ILIKE` searches, and milestone-aware goal search (`EXISTS` over `milestones.title`). Runs goal creation, updates, and milestone toggles inside transactions. Sorts nullable `dueDate` and `targetDate` columns using `DESC NULLS LAST`.
- **`infrastructure/adapters/ai/`** — Configures Google ADK `RouterAgent` and three specialists (`TaskAgent`, `NoteAgent`, `GoalAgent`). Every tool runs through domain services using shared domain enum tuples. Tool wrappers validate ID parameters with `assertValidUuid` and `assertValidUuidArray` before calling services.
- **`infrastructure/endpoints/`** — Exposes tRPC routers (`task`, `note`, `goal`, `agent`) over HTTP and WebSockets (`/trpc`). Validates WebSocket `Origin` headers against `CORS_ORIGINS` and disables wildcard CORS credentials. Applies `TRUST_PROXY`, security headers, 256 KiB body limits, bounded rate limits, and sanitized production 5xx errors. Shutdown broadcasts reconnects, sends close code `1001`, terminates stragglers, and drains idle HTTP sockets.
- **`infrastructure/health/`** — Exposes `/health`, `/health/live`, and `/health/ready`. Readiness checks database connectivity and AI configuration without spending live LLM quota.

### Conversation Lifecycle & Session Management

- **Per-conversation serialization** — `KeyedAsyncQueue` serializes concurrent `chat` and `chatStream` turns on the same `conversationId` without blocking other conversations.
- **Custom title preservation** — `ConversationService` auto-generates a title after turn 1 only when the conversation is untitled or named `"New Conversation"`. Custom user titles stay intact.
- **Session eviction and bounds** — `AdkAgentAdapter` bounds in-memory sessions with a TTL/LRU cache. `ConversationService` invokes `evictSession` on conversation delete, message edit, message delete, stream cancellation, and turn failure. Failed turns keep the user message without persisting synthetic error model rows.
- **Clean LLM inputs** — `stripProtocolTags` (`domain/shared/protocol-tags.ts`) removes `<routing-info>`, `<*-card>`, and `<agent-trace>` blocks using balanced-JSON scanning. The backend strips these tags before history hydration, title generation, and tail conversation summarization (most recent 4,000 characters).

### Streaming & Trace Architecture

1. The frontend subscribes to `agent.chatStream` over WebSocket (`wsLink`) in live mode or `createDemoLink` in static demo mode.
2. `agent.chatStream` forwards tRPC v11 `opts.signal` through `ConversationService` and `AdkAgentAdapter` into `withTimeout`. Client disconnects abort the turn immediately instead of waiting for idle or total timeouts.
3. In live mode, `AdkAgentAdapter` runs ADK with `StreamingMode.SSE`. `AgentTraceTracker` observes routing transfers, tool calls, and responses. It emits live optional `trace` snapshots on stream chunks as tool steps finish.
4. When Langfuse is enabled, `AgentTraceTracker` opens a `tool:<name>` child span for each tool execution. `summarizeToolArgs` and `summarizeToolResult` (`entity-card.collector.ts`) plus `redactSecrets` (`domain/shared/redact.ts`, re-exported by `entity-card.collector.ts`) scrub sensitive keys and credential-shaped token values before recording summaries or spans. Traces flush non-blockingly per turn, mark cancelled streams cleanly, and drain via `shutdownAsync()` on process exit.
5. `AdkAgentAdapter` emits `<routing-info>{AgentName}</routing-info>` and collects tool outputs via `collectCards` (`entity-card.collector.ts`). It appends `<task-card>`, `<note-card>`, or `<goal-card>` tags and a finalized `<agent-trace>{...}</agent-trace>` payload.
6. `ConversationService` saves the full assistant message before yielding `done: true` so client refetches observe the stored reply and trace.
7. `message-parser.ts` uses balanced-JSON scanning to hide partial and complete protocol tags while streaming. It validates `<agent-trace>` payloads, renders routing pills and clickable entity cards, and syncs the side panel.

## Frontend Architecture

- **State management** — TanStack Query manages server state via tRPC hooks with optimistic updates and rollback on board moves and milestone toggles. Local UI state lives in React state and focused contexts (`EntityPanelContext`, `ToastProvider`).
- **Trace Inspector** — Assistant messages render a collapsible **Routing & Tool Execution Trace** card from live `trace` snapshots and persisted `<agent-trace>` tags. The card displays Router rationale, delegated specialist (`TaskAgent`, `NoteAgent`, `GoalAgent`, or direct `RouterAgent`), and cross-domain indicators. Each tool row shows scoped tool names (`READ`/`WRITE`) and argument/result summaries.
- **Workspace Craft & Accessibility** — Shared `@dnd-kit/core` Kanban boards provide pointer and keyboard drag-and-drop handles (`KanbanDragHandle`) across Tasks, Notes, and Goals. Task cards also include inline status and priority controls, and every entity exposes an Edit dialog. Notes show clamped plain-text excerpts on cards, render full Markdown in the editor Preview tab, and filter via category/tag dropdowns and clickable card tag pills. Goals expose accessible milestone checklists (`role="progressbar"`, completion percentages, full-row toggles) and milestone-aware search. Mobile viewports add a bottom tab bar (`Chat`, `Tasks`, `Notes`, `Goals`) alongside non-blocking Auto Demo playback.
- **Bundle Splitting & Lazy Loading** — Vite 8 Rolldown groups vendor dependencies into `vendor`, `query`, `forms`, `markdown`, `dnd`, and `ui` chunks. Workspace panel views and the Markdown renderer lazy-load to keep initial chat load fast.
- **Static Demo Transport (`src/demo/`)** — Setting `VITE_DEMO_MODE=true` replaces `httpBatchLink` and `wsLink` with terminating `createDemoLink()`. That link routes every procedure to `DemoStore` (versioned `localStorage` with **Reset demo** in the sidebar footer) and the client-side `agent-engine`. The engine mirrors live routing archetypes, compound cross-domain delegation, live `trace` snapshots, `<agent-trace>` persistence, and clean cancellation. React hooks and UI components run unchanged across live and static deployments.
