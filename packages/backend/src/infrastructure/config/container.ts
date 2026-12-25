import { ConversationService, GoalService, NoteService, TaskService } from "../../domain/index.js";
import { AdkAgentAdapter } from "../adapters/ai/adk-agent.adapter.js";
import {
  createDbClient,
  DrizzleConversationRepository,
  DrizzleGoalRepository,
  DrizzleMessageRepository,
  DrizzleNoteRepository,
  DrizzleTaskRepository,
} from "../adapters/persistence/drizzle/index.js";
import {
  createAiHealthCheck,
  createDatabaseHealthCheck,
  createMemoryHealthCheck,
  HealthCheckRegistry,
} from "../health/index.js";
import { createLogger } from "../logging/index.js";
import { RateLimiter, RateLimitPresets } from "../middleware/index.js";
import type { Config, Container } from "./types.js";

export function createContainer(config: Config): Container {
  const logger = createLogger({
    level: config.logging.level,
    format: config.logging.format,
    enabled: true,
  });

  logger.info("Initializing container", {
    env: config.env,
    port: config.server.port,
  });

  const db = createDbClient(config.database.url, {
    poolSize: config.database.poolSize,
    ssl: config.database.ssl,
  });

  const rateLimiter = new RateLimiter({
    ...RateLimitPresets.standard(),
    enabled: config.rateLimit.enabled,
    windowMs: config.rateLimit.windowMs,
    maxRequests: config.rateLimit.maxRequests,
  });

  const exposeHealthDetails = config.env !== "production";
  const healthCheckRegistry = new HealthCheckRegistry(logger, "1.0.0", {
    exposeDetails: exposeHealthDetails,
  });
  healthCheckRegistry.register(
    "database",
    createDatabaseHealthCheck(db, { exposeDetails: exposeHealthDetails, logger }),
  );
  healthCheckRegistry.register("memory", createMemoryHealthCheck(500));
  healthCheckRegistry.register(
    "ai",
    createAiHealthCheck(config.gemini.apiKey, config.gemini.model),
  );

  const taskRepository = new DrizzleTaskRepository(db);
  const conversationRepository = new DrizzleConversationRepository(db);
  const messageRepository = new DrizzleMessageRepository(db);
  const noteRepository = new DrizzleNoteRepository(db);
  const goalRepository = new DrizzleGoalRepository(db);

  const taskService = new TaskService(taskRepository);
  const noteService = new NoteService(noteRepository);
  const goalService = new GoalService(goalRepository);

  const aiAgent = new AdkAgentAdapter(
    {
      taskService,
      noteService,
      goalService,
      model: config.gemini.model,
      routerModel: config.gemini.routerModel,
      apiKey: config.gemini.apiKey,
      langfuseConfig: config.langfuse,
    },
    logger,
  );

  const conversationService = new ConversationService(
    conversationRepository,
    messageRepository,
    aiAgent,
  );

  async function shutdown(): Promise<void> {
    logger.info("Shutting down container...");
    rateLimiter.destroy();
    await db.close();
    logger.info("Container shutdown complete");
  }

  return {
    config,
    logger,
    db,
    rateLimiter,
    healthCheckRegistry,
    taskRepository,
    conversationRepository,
    messageRepository,
    noteRepository,
    goalRepository,
    aiAgent,
    taskService,
    noteService,
    goalService,
    conversationService,
    shutdown,
  };
}
