# Contributing

Contributions are welcome. Follow these guidelines to keep the codebase clean, fast, and reliable.

## Prerequisites

- Node.js 22+
- pnpm 12+ (pinned via `packageManager: pnpm@12.29.0`)
- Docker (only needed for full-stack PostgreSQL / optional Langfuse development)

## Local Setup

```bash
pnpm install
```

Run the frontend in standalone static demo mode without PostgreSQL or API keys:

```bash
VITE_DEMO_MODE=true pnpm --filter frontend dev
```

Or run the full stack with PostgreSQL:

```bash
cp .env.example .env
# Set GEMINI_API_KEY in .env (GEMINI_MODEL defaults to gemini-2.5-flash-lite; .env.example sets GEMINI_ROUTER_MODEL=gemini-2.5-flash, and omitting it falls back to GEMINI_MODEL)
pnpm infra:up
pnpm db:push
pnpm db:seed
pnpm dev
```

Use `pnpm infra:observability` when you also want the local Langfuse v3 stack (`langfuse` profile). Copy `packages/frontend/.env.example` to `packages/frontend/.env` if you need a custom `VITE_API_URL`.

## Verification Checks

Run all checks before submitting changes:

```bash
pnpm format:check     # Biome formatting and import sorting
pnpm lint             # ESLint across backend and frontend
pnpm typecheck        # Build backend declarations and run strict TypeScript checks
pnpm test             # Offline backend + frontend Vitest unit suites (no DB or API keys)
pnpm build            # Production backend + frontend build
pnpm build:demo       # Standalone static demo build (VITE_DEMO_MODE=true)
```

To run live Gemini integration tests when `GEMINI_API_KEY` is configured:

```bash
pnpm test:integration
```

## Testing Expectations

- `pnpm test` runs backend and frontend Vitest suites offline without PostgreSQL or external API keys.
- Backend tests cover domain services, shared utilities, Drizzle query helpers, ADK streaming traces, AI tools, middleware, and tRPC routers.
- Frontend tests cover `message-parser`, `DemoStore`, `DemoLink`, the simulated multi-agent engine, validation schemas, and component helpers.
- Add or update focused unit tests alongside bug fixes, routing updates, and new features.

## Code Conventions

- **Enforce domain purity** — Keep `packages/backend/src/domain/` free of infrastructure imports (Express, Drizzle, `@google/adk`, Langfuse). Place pure helpers like `protocol-tags.ts` and `tags.ts` in `domain/shared/`.
- **Centralize business rules** — Route both tRPC procedures and AI tools through domain services so validation, trimming, and tag normalization stay unified.
- **Validate all boundaries** — Validate external inputs with Zod v4 schemas and map domain errors via `AppError`. Guard AI tool ID arguments with `assertValidUuid` and `assertValidUuidArray`.
- **Keep live and demo contracts aligned** — Update `packages/frontend/src/demo/` whenever you change tRPC procedures, stream chunks, `<agent-trace>` metadata, or routing rules.
- **Format with Biome** — Run `pnpm format` to apply Biome formatting and import sorting across `packages/backend/src/` and `packages/frontend/src/`.
