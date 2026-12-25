import { sql } from "drizzle-orm";
import type { Request, Response } from "express";
import { Router } from "express";
import { redactSecrets } from "../../domain/index.js";
import type { DbClient } from "../adapters/persistence/drizzle/client.js";
import type { Logger } from "../logging/index.js";

type HealthStatus = "healthy" | "unhealthy" | "degraded";

interface HealthCheckResult {
  status: HealthStatus;
  message?: string;
  duration?: number;
}

interface ComponentHealth {
  name: string;
  status: HealthStatus;
  message?: string;
  duration?: number;
}

interface HealthResponse {
  status: HealthStatus;
  timestamp: string;
  version: string;
  uptime: number;
  components: ComponentHealth[];
}

type HealthChecker = () => Promise<HealthCheckResult>;

interface AiHealthCheckOptions {
  verifyRemote?: boolean;
  cacheTtlMs?: number;
  timeoutMs?: number;
}

export interface HealthCheckRegistryOptions {
  exposeDetails?: boolean;
}

export interface DatabaseHealthCheckOptions {
  exposeDetails?: boolean;
  logger?: Logger;
}

/**
 * Health check registry for managing component health checks.
 */
export class HealthCheckRegistry {
  private checks = new Map<string, HealthChecker>();
  private startTime = Date.now();
  private logger: Logger;
  private version: string;
  private readonly exposeDetailsOption?: boolean;

  constructor(logger: Logger, version: string = "1.0.0", options: HealthCheckRegistryOptions = {}) {
    this.logger = logger.child({ component: "HealthCheck" });
    this.version = version;
    this.exposeDetailsOption = options.exposeDetails;
  }

  private shouldExposeDetails(): boolean {
    return this.exposeDetailsOption ?? process.env.NODE_ENV !== "production";
  }

  private sanitizeComponentMessage(
    name: string,
    status: HealthStatus,
    message?: string,
  ): string | undefined {
    if (status === "healthy") {
      return message !== undefined ? redactSecrets(message) : undefined;
    }
    if (this.shouldExposeDetails()) {
      return message !== undefined ? redactSecrets(message) : undefined;
    }
    return name === "database" ? "Database unavailable" : "Check failed";
  }

  register(name: string, checker: HealthChecker): void {
    this.checks.set(name, checker);
    this.logger.debug("Health check registered", { name });
  }

  unregister(name: string): void {
    this.checks.delete(name);
  }

  /**
   * Run all registered health checks concurrently.
   */
  async checkAll(): Promise<HealthResponse> {
    const entries = Array.from(this.checks.entries());
    const components: ComponentHealth[] = await Promise.all(
      entries.map(async ([name, checker]): Promise<ComponentHealth> => {
        const start = performance.now();
        try {
          const result = await checker();
          if (result.status !== "healthy" && result.message) {
            if (result.status === "unhealthy") {
              this.logger.error("Health check reported unhealthy status", undefined, {
                name,
                message: result.message,
              });
            } else {
              this.logger.warn("Health check reported degraded status", {
                name,
                message: result.message,
              });
            }
          }
          return {
            name,
            status: result.status,
            message: this.sanitizeComponentMessage(name, result.status, result.message),
            duration: Math.round(performance.now() - start),
          };
        } catch (error) {
          if (error instanceof Error) {
            this.logger.error("Health check threw an error", error, { name });
          } else {
            this.logger.error("Health check threw an error", undefined, {
              name,
              error: String(error),
            });
          }
          const rawMessage = error instanceof Error ? error.message : "Unknown error";
          return {
            name,
            status: "unhealthy",
            message: this.sanitizeComponentMessage(name, "unhealthy", rawMessage),
            duration: Math.round(performance.now() - start),
          };
        }
      }),
    );

    let overallStatus: HealthStatus = "healthy";
    for (const component of components) {
      if (component.status === "unhealthy") {
        overallStatus = "unhealthy";
        break;
      }
      if (component.status === "degraded") {
        overallStatus = "degraded";
      }
    }

    return {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      version: this.version,
      uptime: Math.round((Date.now() - this.startTime) / 1000),
      components,
    };
  }

  async checkLiveness(): Promise<{ status: "ok" }> {
    return { status: "ok" };
  }

  /**
   * Readiness status code: 503 only when a critical dependency (such as the
   * database) is unhealthy. Degraded or unavailable AI must not take CRUD down.
   */
  getReadinessStatusCode(response: HealthResponse): number {
    const hasCriticalUnhealthy = response.components.some(
      (component) => component.status === "unhealthy" && component.name !== "ai",
    );
    return hasCriticalUnhealthy ? 503 : 200;
  }

  createRouter(): Router {
    const router = Router();

    router.get("/health/live", async (_req: Request, res: Response) => {
      const result = await this.checkLiveness();
      res.json(result);
    });

    router.get("/health/ready", async (_req: Request, res: Response) => {
      const result = await this.checkAll();
      res.status(this.getReadinessStatusCode(result)).json(result);
    });

    router.get("/health", async (_req: Request, res: Response) => {
      const result = await this.checkAll();
      const statusCode = result.status === "unhealthy" ? 503 : 200;
      res.status(statusCode).json(result);
    });

    return router;
  }
}

export function createDatabaseHealthCheck(
  db: DbClient,
  options: DatabaseHealthCheckOptions = {},
): HealthChecker {
  return async () => {
    try {
      await db.execute(sql`SELECT 1`);
      return { status: "healthy" };
    } catch (error) {
      const exposeDetails = options.exposeDetails ?? process.env.NODE_ENV !== "production";
      if (options.logger) {
        if (error instanceof Error) {
          options.logger.error("Database health check failed", error);
        } else {
          options.logger.error("Database health check failed", undefined, {
            error: String(error),
          });
        }
      }
      if (!exposeDetails) {
        return {
          status: "unhealthy",
          message: "Database unavailable",
        };
      }
      return {
        status: "unhealthy",
        message:
          error instanceof Error ? redactSecrets(error.message) : "Database connection failed",
      };
    }
  };
}

export function createMemoryHealthCheck(thresholdMB: number = 500): HealthChecker {
  return async () => {
    const used = process.memoryUsage().heapUsed / 1024 / 1024;
    const total = process.memoryUsage().heapTotal / 1024 / 1024;

    if (used > thresholdMB) {
      return {
        status: "degraded",
        message: `High memory usage: ${Math.round(used)}MB / ${Math.round(total)}MB`,
      };
    }

    return {
      status: "healthy",
      message: `Memory: ${Math.round(used)}MB / ${Math.round(total)}MB`,
    };
  };
}

/**
 * AI (Gemini) health check factory.
 * By default verifies configuration readiness without burning live API quota.
 * Optionally performs a cached metadata GET using the x-goog-api-key header.
 */
export function createAiHealthCheck(
  apiKey: string,
  model: string,
  options: AiHealthCheckOptions = {},
): HealthChecker {
  const verifyRemote = options.verifyRemote ?? false;
  const cacheTtlMs = options.cacheTtlMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 5_000;

  let cached: { result: HealthCheckResult; expiresAt: number } | null = null;

  return async () => {
    if (!apiKey?.trim() || !model?.trim()) {
      return {
        status: "degraded",
        message: "Gemini API key or model is not configured",
      };
    }

    if (!verifyRemote) {
      return {
        status: "healthy",
        message: `Gemini configured (model: ${model})`,
      };
    }

    const now = Date.now();
    if (cached && now < cached.expiresAt) {
      return cached.result;
    }

    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`,
        {
          method: "GET",
          headers: { "x-goog-api-key": apiKey },
          signal: AbortSignal.timeout(timeoutMs),
        },
      );

      const result: HealthCheckResult = response.ok
        ? { status: "healthy", message: `Gemini model ${model} reachable` }
        : { status: "degraded", message: `Gemini API returned ${response.status}` };

      cached = { result, expiresAt: now + cacheTtlMs };
      return result;
    } catch (error) {
      const result: HealthCheckResult = {
        status: "degraded",
        message: `Gemini: ${error instanceof Error ? redactSecrets(error.message) : "Failed"}`,
      };
      cached = { result, expiresAt: now + Math.min(cacheTtlMs, 10_000) };
      return result;
    }
  };
}
