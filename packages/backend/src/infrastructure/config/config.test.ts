import { afterEach, describe, expect, it } from "vitest";
import {
  configSchema,
  getConfig,
  isLangfuseConfigured,
  loadConfig,
  resetConfig,
} from "./config.js";

describe("configSchema", () => {
  const validConfig = {
    env: "development",
    server: { port: 3000, host: "0.0.0.0", corsOrigins: ["http://localhost:5173"] },
    database: { url: "postgres://localhost:5432/test", poolSize: 10, ssl: false },
    gemini: { apiKey: "test-key", model: "gemini-2.0-flash" },
    langfuse: {
      secretKey: "sk-test",
      publicKey: "pk-test",
      baseUrl: "http://localhost:3001",
      enabled: true,
    },
    logging: { level: "info", format: "pretty" },
    rateLimit: { enabled: true, windowMs: 60000, maxRequests: 100 },
  };

  afterEach(() => {
    resetConfig();
  });

  it("accepts valid config", () => {
    const result = configSchema.safeParse(validConfig);
    expect(result.success).toBe(true);
  });

  it("applies defaults for optional fields including omitted langfuse, gemini model, and trustProxy", () => {
    const minimal = {
      database: { url: "postgres://localhost/db" },
      gemini: { apiKey: "key" },
    };

    const result = configSchema.safeParse(minimal);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.env).toBe("development");
      expect(result.data.server.port).toBe(3000);
      expect(result.data.server.host).toBe("0.0.0.0");
      expect(result.data.server.trustProxy).toBe(false);
      expect(result.data.database.ssl).toBe(false);
      expect(result.data.gemini.model).toBe("gemini-2.5-flash-lite");
      expect(result.data.logging.level).toBe("info");
      expect(result.data.rateLimit.enabled).toBe(true);
      expect(result.data.rateLimit.maxRequests).toBe(100);
      expect(result.data.langfuse.enabled).toBe(false);
      expect(result.data.langfuse.secretKey).toBeUndefined();
      expect(result.data.langfuse.publicKey).toBeUndefined();
      expect(isLangfuseConfigured(result.data.langfuse)).toBe(false);
    }
  });

  it("parses TRUST_PROXY as false, true, or positive hop count and rejects invalid values", () => {
    for (const val of [false, "false", "FALSE", "0", 0, "", "  "]) {
      const res = configSchema.safeParse({
        ...validConfig,
        server: { ...validConfig.server, trustProxy: val },
      });
      expect(res.success).toBe(true);
      if (res.success) expect(res.data.server.trustProxy).toBe(false);
    }

    for (const val of [true, "true", "TRUE", " true "]) {
      const res = configSchema.safeParse({
        ...validConfig,
        server: { ...validConfig.server, trustProxy: val },
      });
      expect(res.success).toBe(true);
      if (res.success) expect(res.data.server.trustProxy).toBe(true);
    }

    for (const [input, expected] of [
      ["1", 1],
      [1, 1],
      ["2", 2],
      [3, 3],
    ] as const) {
      const res = configSchema.safeParse({
        ...validConfig,
        server: { ...validConfig.server, trustProxy: input },
      });
      expect(res.success).toBe(true);
      if (res.success) expect(res.data.server.trustProxy).toBe(expected);
    }

    for (const invalid of ["yes", "no", "-1", -1, "1.5", "loopback"]) {
      const res = configSchema.safeParse({
        ...validConfig,
        server: { ...validConfig.server, trustProxy: invalid },
      });
      expect(res.success).toBe(false);
    }
  });

  it("coerces string port to number", () => {
    const config = {
      ...validConfig,
      server: { ...validConfig.server, port: "8080" },
    };
    const result = configSchema.safeParse(config);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.server.port).toBe(8080);
    }
  });

  it("parses explicit env boolean strings accurately", () => {
    const trueCases = [true, "true", "TRUE", "1", " true "];
    for (const val of trueCases) {
      const res = configSchema.safeParse({
        ...validConfig,
        database: { ...validConfig.database, ssl: val },
      });
      expect(res.success).toBe(true);
      if (res.success) expect(res.data.database.ssl).toBe(true);
    }

    const falseCases = [false, "false", "FALSE", "0", "", "  "];
    for (const val of falseCases) {
      const res = configSchema.safeParse({
        ...validConfig,
        rateLimit: { ...validConfig.rateLimit, enabled: val },
        langfuse: { ...validConfig.langfuse, enabled: val },
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.rateLimit.enabled).toBe(false);
        expect(res.data.langfuse.enabled).toBe(false);
      }
    }
  });

  it("rejects invalid boolean strings", () => {
    for (const invalid of ["yes", "no", "on", "off", "2", "definitely"]) {
      const res = configSchema.safeParse({
        ...validConfig,
        rateLimit: { ...validConfig.rateLimit, enabled: invalid },
      });
      expect(res.success).toBe(false);
    }
  });

  it("treats empty-string langfuse fields as omitted and unconfigured", () => {
    const result = configSchema.safeParse({
      ...validConfig,
      langfuse: {
        secretKey: "",
        publicKey: "",
        baseUrl: "",
        enabled: "true",
      },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.langfuse.secretKey).toBeUndefined();
      expect(result.data.langfuse.publicKey).toBeUndefined();
      expect(result.data.langfuse.baseUrl).toBeUndefined();
      expect(isLangfuseConfigured(result.data.langfuse)).toBe(false);
    }
  });

  it("treats langfuse as unconfigured when enabled=false even if keys are set", () => {
    const result = configSchema.safeParse({
      ...validConfig,
      langfuse: {
        secretKey: "sk-test",
        publicKey: "pk-test",
        baseUrl: "http://localhost:3001",
        enabled: "false",
      },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.langfuse.enabled).toBe(false);
      expect(isLangfuseConfigured(result.data.langfuse)).toBe(false);
    }
  });

  it("treats langfuse as configured only when enabled and both keys are present", () => {
    const result = configSchema.safeParse(validConfig);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(isLangfuseConfigured(result.data.langfuse)).toBe(true);
    }
  });

  it("rejects missing database URL", () => {
    const config = {
      ...validConfig,
      database: { ...validConfig.database, url: "" },
    };
    const result = configSchema.safeParse(config);
    expect(result.success).toBe(false);
  });

  it("rejects missing gemini API key", () => {
    const config = {
      ...validConfig,
      gemini: { ...validConfig.gemini, apiKey: "" },
    };
    const result = configSchema.safeParse(config);
    expect(result.success).toBe(false);
  });

  it("rejects invalid port range", () => {
    const tooHigh = {
      ...validConfig,
      server: { ...validConfig.server, port: 99999 },
    };
    expect(configSchema.safeParse(tooHigh).success).toBe(false);

    const tooLow = {
      ...validConfig,
      server: { ...validConfig.server, port: 0 },
    };
    expect(configSchema.safeParse(tooLow).success).toBe(false);
  });

  it("rejects invalid env value", () => {
    const config = { ...validConfig, env: "staging" };
    const result = configSchema.safeParse(config);
    expect(result.success).toBe(false);
  });

  it("rejects invalid log level", () => {
    const config = {
      ...validConfig,
      logging: { level: "verbose", format: "pretty" },
    };
    const result = configSchema.safeParse(config);
    expect(result.success).toBe(false);
  });

  it("rejects invalid langfuse baseUrl (not a URL)", () => {
    const config = {
      ...validConfig,
      langfuse: { ...validConfig.langfuse, baseUrl: "not-a-url" },
    };
    const result = configSchema.safeParse(config);
    expect(result.success).toBe(false);
  });

  it("accepts all valid environments", () => {
    for (const env of ["development", "production", "test"]) {
      const result = configSchema.safeParse({ ...validConfig, env });
      expect(result.success).toBe(true);
    }
  });

  it("accepts optional gemini routerModel", () => {
    const config = {
      ...validConfig,
      gemini: { ...validConfig.gemini, routerModel: "gemini-2.0-flash-lite" },
    };
    const result = configSchema.safeParse(config);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.gemini.routerModel).toBe("gemini-2.0-flash-lite");
    }
  });

  it("validates and normalizes CORS_ORIGINS and rejects malformed entries", () => {
    const valid = configSchema.safeParse({
      ...validConfig,
      server: {
        ...validConfig.server,
        corsOrigins: ["HTTPS://Example.COM/", "*", "http://localhost:5173"],
      },
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.server.corsOrigins).toEqual([
        "https://example.com",
        "*",
        "http://localhost:5173",
      ]);
    }

    for (const invalidOrigin of [
      "not-a-url",
      "http://localhost:5173/path",
      "http://user:pass@localhost:5173",
      "javascript:alert(1)",
      "null",
    ]) {
      const invalid = configSchema.safeParse({
        ...validConfig,
        server: { ...validConfig.server, corsOrigins: [invalidOrigin] },
      });
      expect(invalid.success).toBe(false);
    }
  });
});

describe("loadConfig / getConfig", () => {
  afterEach(() => {
    resetConfig();
  });

  it("loads config lazily from provided env with safe defaults for Langfuse, GEMINI_MODEL, and TRUST_PROXY", () => {
    const cfg = loadConfig(
      {
        NODE_ENV: "test",
        DATABASE_URL: "postgres://localhost:5432/test",
        GEMINI_API_KEY: "test-key",
        RATE_LIMIT_ENABLED: "false",
        TRUST_PROXY: "1",
        DB_SSL: "0",
      },
      { loadDotenv: false },
    );

    expect(cfg.env).toBe("test");
    expect(cfg.gemini.model).toBe("gemini-2.5-flash-lite");
    expect(cfg.server.trustProxy).toBe(1);
    expect(cfg.rateLimit.enabled).toBe(false);
    expect(cfg.langfuse.enabled).toBe(false);
    expect(cfg.database.ssl).toBe(false);
    expect(isLangfuseConfigured(cfg.langfuse)).toBe(false);
  });

  it("throws descriptive validation error when required env vars are missing", () => {
    expect(() =>
      loadConfig(
        {
          DATABASE_URL: "",
          GEMINI_API_KEY: "",
          GEMINI_MODEL: "",
        },
        { loadDotenv: false },
      ),
    ).toThrow("Configuration validation failed:");
  });

  it("caches config via getConfig and clears via resetConfig", () => {
    const prevEnv = { ...process.env };
    try {
      process.env.DATABASE_URL = "postgres://localhost:5432/cached";
      process.env.GEMINI_API_KEY = "key-1";
      process.env.GEMINI_MODEL = "gemini-2.5-flash";
      process.env.LANGFUSE_ENABLED = "false";
      resetConfig();

      const first = getConfig();
      process.env.GEMINI_API_KEY = "key-2";
      const second = getConfig();
      expect(second).toBe(first);
      expect(second.gemini.apiKey).toBe("key-1");

      resetConfig();
      const third = getConfig();
      expect(third.gemini.apiKey).toBe("key-2");
    } finally {
      process.env = prevEnv;
      resetConfig();
    }
  });
});
