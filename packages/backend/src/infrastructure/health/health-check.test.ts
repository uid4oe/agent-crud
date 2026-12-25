import { afterEach, describe, expect, it, vi } from "vitest";
import type { DbClient } from "../adapters/persistence/drizzle/client.js";
import { createLogger } from "../logging/index.js";
import {
  createAiHealthCheck,
  createDatabaseHealthCheck,
  createMemoryHealthCheck,
  HealthCheckRegistry,
} from "./health-check.js";

function silentLogger() {
  return createLogger({ enabled: false });
}

describe("HealthCheckRegistry", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports healthy when all checks pass", async () => {
    const registry = new HealthCheckRegistry(silentLogger(), "1.0.0");
    registry.register("db", async () => ({ status: "healthy" }));
    registry.register("cache", async () => ({ status: "healthy" }));

    const result = await registry.checkAll();

    expect(result.status).toBe("healthy");
    expect(result.version).toBe("1.0.0");
    expect(result.components).toHaveLength(2);
    expect(result.components[0].status).toBe("healthy");
    expect(result.uptime).toBeGreaterThanOrEqual(0);
    expect(result.timestamp).toBeDefined();
  });

  it("runs registered health checks in parallel", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    const delay = 50;
    registry.register("a", async () => {
      await new Promise((r) => setTimeout(r, delay));
      return { status: "healthy" };
    });
    registry.register("b", async () => {
      await new Promise((r) => setTimeout(r, delay));
      return { status: "healthy" };
    });
    registry.register("c", async () => {
      await new Promise((r) => setTimeout(r, delay));
      return { status: "healthy" };
    });

    const start = performance.now();
    const result = await registry.checkAll();
    const elapsed = performance.now() - start;

    expect(result.components).toHaveLength(3);
    // Sequential would take >= 150ms; parallel should finish close to ~50ms
    expect(elapsed).toBeLessThan(130);
  });

  it("reports unhealthy when any check fails", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    registry.register("db", async () => ({ status: "healthy" }));
    registry.register("broken", async () => ({
      status: "unhealthy",
      message: "Connection refused",
    }));

    const result = await registry.checkAll();

    expect(result.status).toBe("unhealthy");
    expect(result.components.find((c) => c.name === "broken")?.message).toBe("Connection refused");
  });

  it("reports degraded when a check is degraded but none unhealthy", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    registry.register("db", async () => ({ status: "healthy" }));
    registry.register("memory", async () => ({ status: "degraded", message: "High usage" }));

    const result = await registry.checkAll();

    expect(result.status).toBe("degraded");
  });

  it("keeps /health/ready returning 200 when AI is degraded and database is healthy", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    registry.register("database", async () => ({ status: "healthy" }));
    registry.register("ai", async () => ({ status: "degraded", message: "Quota limited" }));

    const result = await registry.checkAll();
    expect(result.status).toBe("degraded");
    expect(registry.getReadinessStatusCode(result)).toBe(200);
  });

  it("fails /health/ready with 503 when database is unhealthy", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    registry.register("database", async () => ({
      status: "unhealthy",
      message: "Connection refused",
    }));
    registry.register("ai", async () => ({ status: "healthy" }));

    const result = await registry.checkAll();
    expect(result.status).toBe("unhealthy");
    expect(registry.getReadinessStatusCode(result)).toBe(503);
  });

  it("catches thrown errors and marks as unhealthy", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    registry.register("explosive", async () => {
      throw new Error("kaboom");
    });

    const result = await registry.checkAll();

    expect(result.status).toBe("unhealthy");
    expect(result.components[0].message).toBe("kaboom");
  });

  it("measures duration of health checks", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    registry.register("slow", async () => {
      await new Promise((r) => setTimeout(r, 10));
      return { status: "healthy" };
    });

    const result = await registry.checkAll();

    expect(result.components[0].duration).toBeGreaterThanOrEqual(0);
  });

  it("unregister removes a check", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    registry.register("temp", async () => ({ status: "healthy" }));
    registry.unregister("temp");

    const result = await registry.checkAll();
    expect(result.components).toHaveLength(0);
  });

  it("liveness always returns ok", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    const result = await registry.checkLiveness();
    expect(result.status).toBe("ok");
  });

  it("reports healthy with no registered checks", async () => {
    const registry = new HealthCheckRegistry(silentLogger());
    const result = await registry.checkAll();
    expect(result.status).toBe("healthy");
    expect(result.components).toHaveLength(0);
  });

  it("sanitizes component error messages in production mode while preserving internal logging", async () => {
    const logger = createLogger({ level: "error", format: "json", enabled: true });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const registry = new HealthCheckRegistry(logger, "1.0.0", { exposeDetails: false });

    const fakeKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
    registry.register("database", async () => ({
      status: "unhealthy",
      message: "password authentication failed for postgres://admin:secret@db:5432/prod",
    }));
    registry.register("external", async () => {
      throw new Error(`Upstream failure with ${fakeKey}`);
    });

    const result = await registry.checkAll();

    expect(result.status).toBe("unhealthy");
    expect(result.components.find((c) => c.name === "database")?.message).toBe(
      "Database unavailable",
    );
    expect(result.components.find((c) => c.name === "external")?.message).toBe("Check failed");
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(JSON.stringify(result)).not.toContain(fakeKey);
    expect(errorSpy).toHaveBeenCalled();
  });
});

describe("createDatabaseHealthCheck", () => {
  it("reports healthy when SELECT 1 succeeds", async () => {
    const db = { execute: vi.fn().mockResolvedValue([{ "?column?": 1 }]) } as unknown as DbClient;
    const check = createDatabaseHealthCheck(db);

    const result = await check();

    expect(result).toEqual({ status: "healthy" });
    expect(db.execute).toHaveBeenCalledTimes(1);
  });

  it("sanitizes database failures in production mode and redacts secrets in non-production", async () => {
    const db = {
      execute: vi
        .fn()
        .mockRejectedValue(
          new Error("connect ECONNREFUSED postgres://admin:supersecret@db:5432/app"),
        ),
    } as unknown as DbClient;

    const prodCheck = createDatabaseHealthCheck(db, { exposeDetails: false });
    const prodResult = await prodCheck();
    expect(prodResult).toEqual({
      status: "unhealthy",
      message: "Database unavailable",
    });
    expect(prodResult.message).not.toContain("supersecret");

    const devCheck = createDatabaseHealthCheck(db, { exposeDetails: true });
    const devResult = await devCheck();
    expect(devResult.status).toBe("unhealthy");
    expect(devResult.message).toBe("connect ECONNREFUSED postgres://[redacted]@db:5432/app");
    expect(devResult.message).not.toContain("supersecret");
  });
});

describe("createAiHealthCheck", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("verifies config readiness locally without calling live Gemini API by default", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const check = createAiHealthCheck("secret-api-key", "gemini-2.5-flash");

    const result = await check();

    expect(result.status).toBe("healthy");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports degraded when API key or model is missing", async () => {
    const check = createAiHealthCheck("", "gemini-2.5-flash");
    const result = await check();
    expect(result.status).toBe("degraded");
  });

  it("uses x-goog-api-key header (not URL query string) and caches when verifyRemote is true", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ name: "models/gemini-2.5-flash" }), { status: 200 }),
      );
    const check = createAiHealthCheck("secret-key", "gemini-2.5-flash", {
      verifyRemote: true,
      cacheTtlMs: 60_000,
    });

    const first = await check();
    const second = await check();

    expect(first.status).toBe("healthy");
    expect(second.status).toBe("healthy");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).not.toContain("secret-key");
    expect(String(url)).not.toContain("?key=");
    expect(String(url)).not.toContain(":generateContent");
    expect(init?.method).toBe("GET");
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("secret-key");
  });
});

describe("createMemoryHealthCheck", () => {
  it("returns healthy when under threshold", async () => {
    const check = createMemoryHealthCheck(9999);
    const result = await check();
    expect(result.status).toBe("healthy");
  });

  it("returns degraded when over threshold", async () => {
    const check = createMemoryHealthCheck(0.001);
    const result = await check();
    expect(result.status).toBe("degraded");
    expect(result.message).toContain("High memory");
  });
});
