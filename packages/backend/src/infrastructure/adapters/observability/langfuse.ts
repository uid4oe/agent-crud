import { Langfuse } from "langfuse";
import { getConfig, isLangfuseConfigured } from "../../config/config.js";
import type { Config } from "../../config/types.js";
import { createLogger, type Logger } from "../../logging/index.js";

let langfuseInstance: Langfuse | null = null;
let langfuseInitialized = false;

function resolveLangfuseConfig(override?: Config["langfuse"]): Config["langfuse"] | null {
  if (override) return override;
  try {
    return getConfig().langfuse;
  } catch {
    return null;
  }
}

export function getLangfuse(logger?: Logger, langfuseConfig?: Config["langfuse"]): Langfuse | null {
  if (langfuseInitialized) {
    return langfuseInstance;
  }

  langfuseInitialized = true;
  const log = (logger ?? createLogger({ level: "info" })).child({ component: "Langfuse" });
  const resolved = resolveLangfuseConfig(langfuseConfig);

  if (!resolved) {
    log.debug("Langfuse config unavailable; tracing disabled");
    return null;
  }

  if (resolved.enabled === false) {
    log.info("Langfuse tracing disabled by configuration");
    return null;
  }

  if (!isLangfuseConfigured(resolved)) {
    log.warn("Langfuse keys not configured; tracing disabled", {
      hint: "Set LANGFUSE_SECRET_KEY and LANGFUSE_PUBLIC_KEY to enable",
    });
    return null;
  }

  langfuseInstance = new Langfuse({
    secretKey: resolved.secretKey!,
    publicKey: resolved.publicKey!,
    baseUrl: resolved.baseUrl,
    flushAt: 1,
    flushInterval: 1000,
  });

  log.info("Langfuse tracing enabled", { baseUrl: resolved.baseUrl });

  return langfuseInstance;
}

export async function shutdownLangfuse(): Promise<void> {
  if (langfuseInstance) {
    const instance = langfuseInstance;
    langfuseInstance = null;
    langfuseInitialized = false;
    await instance.shutdownAsync();
    return;
  }
  langfuseInitialized = false;
}

export function resetLangfuse(): void {
  langfuseInstance = null;
  langfuseInitialized = false;
}
