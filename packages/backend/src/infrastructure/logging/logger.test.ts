import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "./logger.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Logger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("log level filtering", () => {
    it("suppresses debug when level is info", () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const logger = createLogger({ level: "info", enabled: true });

      logger.debug("should not appear");

      expect(spy).not.toHaveBeenCalled();
    });

    it("allows info when level is info", () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const logger = createLogger({ level: "info", enabled: true });

      logger.info("visible");

      expect(spy).toHaveBeenCalled();
    });

    it("allows warn when level is info", () => {
      const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const logger = createLogger({ level: "info", enabled: true });

      logger.warn("warning");

      expect(spy).toHaveBeenCalled();
    });

    it("allows error when level is info", () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const logger = createLogger({ level: "info", enabled: true });

      logger.error("failure", new Error("bad"));

      expect(spy).toHaveBeenCalled();
    });

    it("suppresses everything below error when level is error", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const logger = createLogger({ level: "error", enabled: true });

      logger.debug("nope");
      logger.info("nope");
      logger.warn("nope");

      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it("allows all when level is debug", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const logger = createLogger({ level: "debug", enabled: true });

      logger.debug("d");
      logger.info("i");
      logger.warn("w");
      logger.error("e");

      expect(logSpy).toHaveBeenCalledTimes(2); // debug + info
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(errorSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("enabled flag", () => {
    it("suppresses all output when disabled", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const logger = createLogger({ level: "debug", enabled: false });

      logger.debug("x");
      logger.info("x");
      logger.warn("x");
      logger.error("x");

      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  describe("JSON format", () => {
    it("outputs valid JSON", () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const logger = createLogger({ level: "info", format: "json", enabled: true });

      logger.info("test message", { key: "value" });

      const output = spy.mock.calls[0][0] as string;
      const parsed = JSON.parse(output);
      expect(parsed.message).toBe("test message");
      expect(parsed.level).toBe("info");
      expect(parsed.context).toEqual(expect.objectContaining({ key: "value" }));
      expect(parsed.timestamp).toBeDefined();
    });

    it("includes error details in JSON", () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const logger = createLogger({ level: "error", format: "json", enabled: true });

      logger.error("fail", new Error("boom"));

      const output = spy.mock.calls[0][0] as string;
      const parsed = JSON.parse(output);
      expect(parsed.error.name).toBe("Error");
      expect(parsed.error.message).toBe("boom");
    });
  });

  describe("child logger", () => {
    it("inherits parent context", () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const parent = createLogger({ level: "info", format: "json", enabled: true });
      const child = parent.child({ requestId: "req-1" });

      child.info("from child");

      const output = spy.mock.calls[0][0] as string;
      const parsed = JSON.parse(output);
      expect(parsed.context.requestId).toBe("req-1");
    });

    it("merges child context with call context", () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const parent = createLogger({ level: "info", format: "json", enabled: true });
      const child = parent.child({ service: "task" });

      child.info("test", { method: "create" });

      const output = spy.mock.calls[0][0] as string;
      const parsed = JSON.parse(output);
      expect(parsed.context.service).toBe("task");
      expect(parsed.context.method).toBe("create");
    });

    it("does not affect parent logger context", () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const parent = createLogger({ level: "info", format: "json", enabled: true });
      parent.child({ extra: "data" });

      parent.info("from parent");

      const output = spy.mock.calls[0][0] as string;
      const parsed = JSON.parse(output);
      expect(parsed.context.extra).toBeUndefined();
    });
  });

  describe("createLogger defaults", () => {
    it("defaults to info level, pretty format, enabled", () => {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      const logger = createLogger();
      logger.info("test");
      expect(spy).toHaveBeenCalled();
    });
  });

  describe("secret redaction and log injection sanitization", () => {
    it("redacts secrets across message, nested context (handling circular refs & depth), error.message, and error.stack", () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const logger = createLogger({ level: "info", format: "json", enabled: true });

      const geminiKey = ["AIza", "SyDaGmWKa4JsXZ-HjGw7ISLn_3namBGewQe"].join("");
      const openAiKey = ["sk", "proj", "secret1234567890"].join("-");
      const langfuseSecret = ["sk", "lf", "abcdef1234567890"].join("-");
      const langfusePublic = ["pk", "lf", "abcdef1234567890"].join("-");
      const githubFinePat = ["github", "pat", "11ABCDEF0123456789abcdef"].join("_");
      const bearer = ["Bearer ", "eyJ", "hbGciOiJIUzI1NiJ9.payload.sig"].join("");

      const circular: Record<string, unknown> = { nested: { token: langfuseSecret } };
      circular.self = circular;

      // Build > 8 levels deep structure to verify depth cap
      let deep: Record<string, unknown> = { leaf: "value" };
      for (let i = 0; i < 10; i++) {
        deep = { next: deep };
      }

      const err = new Error(`Failed using ${geminiKey} and ${bearer}`);
      err.stack = `Error: Failed using ${geminiKey}\n    at handler (${openAiKey})`;

      logger.error(`Auth error with ${openAiKey}`, err, {
        list: [langfusePublic, githubFinePat],
        circular,
        deep,
      });

      const rawOutput = errorSpy.mock.calls[0][0] as string;
      const parsed = JSON.parse(rawOutput);

      expect(parsed.message).toBe("Auth error with [redacted]");
      expect(parsed.context.list).toEqual(["[redacted]", "[redacted]"]);
      expect(parsed.context.circular.nested.token).toBe("[redacted]");
      expect(parsed.context.circular.self).toBe("[circular]");
      expect(rawOutput).toContain("[max-depth]");
      expect(parsed.error.message).toBe("Failed using [redacted] and [redacted]");
      expect(parsed.error.stack).toContain("[redacted]");

      for (const secret of [
        geminiKey,
        openAiKey,
        langfuseSecret,
        langfusePublic,
        githubFinePat,
        bearer,
      ]) {
        expect(rawOutput).not.toContain(secret);
      }
    });

    it("strips CR, LF, control chars, and ANSI escape sequences when formatting pretty logs", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      const logger = createLogger({ level: "info", format: "pretty", enabled: true });

      logger.info("Line1\r\nFAKE INFO forged\x1b[31mRED\x1b[0m\x00", {
        userAgent: "Mozilla\r\n2026-01-01 ERROR injected\x1b]0;title\x07",
      });

      const output = logSpy.mock.calls[0][0] as string;
      expect(output).not.toContain("\n");
      expect(output).not.toContain("\r");
      expect(output).not.toContain("\u0000");
      expect(output).not.toContain("\x1b[31m");
      expect(output).not.toContain("\x1b]0;");
      expect(output).toContain("Line1  FAKE INFO forgedRED");
    });
  });
});
