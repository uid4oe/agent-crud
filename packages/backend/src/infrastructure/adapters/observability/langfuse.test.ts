import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../../logging/index.js";
import { getLangfuse, resetLangfuse, shutdownLangfuse } from "./langfuse.js";

describe("Langfuse observability", () => {
  afterEach(async () => {
    await shutdownLangfuse();
    resetLangfuse();
    vi.restoreAllMocks();
  });

  it("returns null without console output when disabled by configuration", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logger = createLogger({ enabled: false });

    const client = getLangfuse(logger, {
      enabled: false,
      secretKey: "sk-test",
      publicKey: "pk-test",
      baseUrl: "http://localhost:3001",
    });

    expect(client).toBeNull();
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("returns null and logs via Logger when keys are omitted", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logger = createLogger({ level: "warn", format: "json", enabled: true });

    const client = getLangfuse(logger, {
      enabled: true,
      secretKey: undefined,
      publicKey: undefined,
      baseUrl: undefined,
    });

    expect(client).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(warnSpy.mock.calls[0][0] as string);
    expect(parsed.context.component).toBe("Langfuse");
    expect(parsed.message).toContain("Langfuse keys not configured");
  });

  it("caches initialization state across subsequent calls until reset", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const logger = createLogger({ level: "warn", format: "json", enabled: true });

    expect(getLangfuse(logger, { enabled: true })).toBeNull();
    expect(getLangfuse(logger, { enabled: true })).toBeNull();

    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
