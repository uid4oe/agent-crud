import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";
import type { Config } from "./types.js";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
let envLoaded = false;

/**
 * Load environment variables from `.env` without overriding existing values.
 * Resolves cleanly from either the monorepo root or `packages/backend` and
 * never throws when `.env` is absent.
 */
export function loadEnv(): void {
  if (envLoaded) return;
  envLoaded = true;

  const candidates = new Set([
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../../.env"),
    path.resolve(moduleDir, "../../../.env"),
    path.resolve(moduleDir, "../../../../../.env"),
  ]);

  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, quiet: true });
    }
  }
}

export function parseEnvBoolean(value: unknown, defaultValue: boolean): unknown {
  if (value === undefined) return defaultValue;
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0" || normalized === "") return false;
  }
  return value;
}

function parseTrustProxy(value: unknown, defaultValue: boolean | number): unknown {
  if (value === undefined) return defaultValue;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (Number.isInteger(value) && value >= 0) {
      return value === 0 ? false : value;
    }
    return value;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "" || normalized === "false") return false;
    if (normalized === "true") return true;
    if (/^\d+$/.test(normalized)) {
      const hops = Number(normalized);
      return hops === 0 ? false : hops;
    }
  }
  return value;
}

const envBoolean = (defaultValue: boolean) =>
  z.preprocess((val) => parseEnvBoolean(val, defaultValue), z.boolean());

const envTrustProxy = (defaultValue: boolean | number) =>
  z.preprocess(
    (val) => parseTrustProxy(val, defaultValue),
    z.union([z.boolean(), z.number().int().min(1)]),
  );

const optionalNonEmptyString = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z.string().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
  z.string().url().optional(),
);

export function normalizeOrigin(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.origin === "null" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      return null;
    }
    return parsed.origin.toLowerCase();
  } catch {
    return null;
  }
}

const corsOriginSchema = z
  .string()
  .trim()
  .refine((value) => value === "*" || normalizeOrigin(value) !== null, {
    message: "Invalid CORS origin (expected '*' or an http(s) origin without path/query)",
  })
  .transform((value) => (value === "*" ? "*" : normalizeOrigin(value)!));

export const configSchema = z.object({
  env: z.enum(["development", "production", "test"]).default("development"),
  server: z
    .object({
      port: z.coerce.number().int().min(1).max(65535).default(3000),
      host: z.string().default("0.0.0.0"),
      corsOrigins: z.array(corsOriginSchema).default(["http://localhost:5173"]),
      trustProxy: envTrustProxy(false),
    })
    .default({
      port: 3000,
      host: "0.0.0.0",
      corsOrigins: ["http://localhost:5173"],
      trustProxy: false,
    }),
  database: z.object({
    url: z.string().min(1),
    poolSize: z.coerce.number().int().min(1).max(100).default(10),
    ssl: envBoolean(false),
  }),
  gemini: z.object({
    apiKey: z.string().min(1),
    model: z.string().min(1).default("gemini-2.5-flash-lite"),
    routerModel: optionalNonEmptyString,
  }),
  langfuse: z
    .object({
      secretKey: optionalNonEmptyString,
      publicKey: optionalNonEmptyString,
      baseUrl: optionalUrl,
      enabled: envBoolean(false),
    })
    .default({
      secretKey: undefined,
      publicKey: undefined,
      baseUrl: undefined,
      enabled: false,
    }),
  logging: z
    .object({
      level: z.enum(["debug", "info", "warn", "error"]).default("info"),
      format: z.enum(["json", "pretty"]).default("pretty"),
    })
    .default({
      level: "info",
      format: "pretty",
    }),
  rateLimit: z
    .object({
      enabled: envBoolean(true),
      windowMs: z.coerce.number().int().min(1000).default(60000),
      maxRequests: z.coerce.number().int().min(1).default(100),
    })
    .default({
      enabled: true,
      windowMs: 60000,
      maxRequests: 100,
    }),
});

export function isLangfuseConfigured(langfuse: Config["langfuse"]): boolean {
  return (
    langfuse.enabled !== false &&
    Boolean(langfuse.secretKey?.trim()) &&
    Boolean(langfuse.publicKey?.trim())
  );
}

export function loadConfig(
  envSource: NodeJS.ProcessEnv = process.env,
  options?: { loadDotenv?: boolean },
): Config {
  if (options?.loadDotenv !== false && envSource === process.env) {
    loadEnv();
  }

  const env = envSource.NODE_ENV || "development";
  const isDev = env === "development";

  const parsedCorsOrigins = envSource.CORS_ORIGINS?.split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const rawConfig = {
    env,
    server: {
      port: envSource.PORT || undefined,
      host: envSource.HOST || undefined,
      corsOrigins:
        parsedCorsOrigins && parsedCorsOrigins.length > 0 ? parsedCorsOrigins : undefined,
      trustProxy: envSource.TRUST_PROXY,
    },
    database: {
      url: envSource.DATABASE_URL,
      poolSize: envSource.DB_POOL_SIZE || undefined,
      ssl: envSource.DB_SSL,
    },
    gemini: {
      apiKey: envSource.GEMINI_API_KEY,
      model: envSource.GEMINI_MODEL?.trim() || undefined,
      routerModel: envSource.GEMINI_ROUTER_MODEL,
    },
    langfuse: {
      secretKey: envSource.LANGFUSE_SECRET_KEY,
      publicKey: envSource.LANGFUSE_PUBLIC_KEY,
      baseUrl: envSource.LANGFUSE_BASE_URL,
      enabled: envSource.LANGFUSE_ENABLED,
    },
    logging: {
      level: envSource.LOG_LEVEL || (isDev ? "debug" : "info"),
      format: envSource.LOG_FORMAT || (isDev ? "pretty" : "json"),
    },
    rateLimit: {
      enabled: envSource.RATE_LIMIT_ENABLED,
      windowMs: envSource.RATE_LIMIT_WINDOW_MS || undefined,
      maxRequests: envSource.RATE_LIMIT_MAX_REQUESTS || envSource.RATE_LIMIT_MAX || undefined,
    },
  };

  const result = configSchema.safeParse(rawConfig);

  if (!result.success) {
    const errors = result.error.issues
      .map((e) => `  - ${e.path.join(".")}: ${e.message}`)
      .join("\n");
    throw new Error(`Configuration validation failed:\n${errors}`);
  }

  return result.data;
}

let configInstance: Config | null = null;

export function getConfig(): Config {
  if (!configInstance) {
    configInstance = loadConfig();
  }
  return configInstance;
}

export function resetConfig(): void {
  configInstance = null;
  envLoaded = false;
}
