import type { ToolInputParameters } from "@google/adk";
import { z } from "zod";
import { AppError, redactSecrets, ValidationError } from "../../../../domain/index.js";
import { createLogger, type Logger } from "../../../logging/index.js";

/** Tool execute argument — the parsed Zod object from the LLM call. */
export type ToolArgs = Record<string, unknown>;

const INTERNAL_TOOL_ERROR_MESSAGE = "Error: An internal error occurred while executing the tool";
const NO_NULL_BYTES_MESSAGE = "String must not contain null bytes";
const noNullBytes = (value: string): boolean => !value.includes("\u0000");

const fallbackToolLogger = createLogger({
  level: "error",
  format: process.env.NODE_ENV === "development" ? "pretty" : "json",
  enabled: process.env.NODE_ENV !== "test",
}).child({ component: "AiTools" });

/** Shared Zod UUID schema for AI tool ID parameters. */
export const uuidArgSchema = z.string().uuid("Expected a valid UUID");

export const boundedString = (maxLength: number) =>
  z.string().max(maxLength).refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });

export const toolTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const toolDescriptionSchema = boundedString(10_000);
export const toolNoteContentSchema = boundedString(100_000);
export const toolSearchQuerySchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const toolTagSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const toolTagsSchema = z.array(toolTagSchema).max(50);
export const toolDateSchema = boundedString(64);
export const toolBulkIdsSchema = z.array(uuidArgSchema).min(1).max(100);

/** Validate a single UUID argument, throwing ValidationError on invalid format. */
export function assertValidUuid(value: unknown, fieldName = "id"): string {
  const parsed = uuidArgSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(`Invalid ${fieldName}: expected a valid UUID`, {
      field: fieldName,
      value,
    });
  }
  return parsed.data;
}

/** Validate an array of UUID arguments, throwing ValidationError on invalid format. */
export function assertValidUuidArray(values: unknown, fieldName = "ids"): string[] {
  const parsed = z.array(uuidArgSchema).max(100).safeParse(values);
  if (!parsed.success) {
    throw new ValidationError(`Invalid ${fieldName}: expected an array of up to 100 valid UUIDs`, {
      field: fieldName,
      values,
    });
  }
  return parsed.data;
}

// ADK's ToolInputParameters accepts Zod v4 objects directly.
export const params = (schema: z.ZodObject<z.ZodRawShape>): ToolInputParameters => schema;

/**
 * Wrap a tool execute function so that operational 4xx domain errors are
 * returned as redacted strings the LLM can reason about, while unexpected or
 * 5xx errors are logged internally without leaking sensitive internals.
 *
 * The returned function accepts `unknown` to satisfy ADK's
 * `ToolExecuteFunction<Schema>` signature, then narrows to `ToolArgs`
 * internally.
 */
export function safeExecute(
  fn: (args: ToolArgs) => Promise<string>,
  logger?: Logger,
): (args: unknown) => Promise<string> {
  const activeLogger = logger ?? fallbackToolLogger;

  return async (args: unknown) => {
    try {
      return await fn(args as ToolArgs);
    } catch (err) {
      if (AppError.isAppError(err) && err.isOperational && err.httpStatus < 500) {
        return `Error: ${redactSecrets(err.message)}`;
      }
      if (err instanceof Error) {
        activeLogger.error("Unexpected AI tool execution error", err);
      } else {
        activeLogger.error("Unexpected AI tool execution error", undefined, {
          error: String(err),
        });
      }
      return INTERNAL_TOOL_ERROR_MESSAGE;
    }
  };
}

/** Minimal shape needed to extract tool metadata for prompt injection. */
export interface ToolMeta {
  readonly name: string;
  readonly description: string;
}

/** Build a markdown table of tool names and descriptions. */
export function buildToolsTable(tools: ToolMeta[]): string {
  const header = "| Tool | Purpose |\n|------|---------|";
  const rows = tools.map((t) => `| ${t.name} | ${t.description} |`);
  return [header, ...rows].join("\n");
}

/** Replace `{{TOOLS_TABLE}}` in a prompt string with a generated markdown table. */
export function injectToolsTable(prompt: string, tools: ToolMeta[]): string {
  return prompt.replace("{{TOOLS_TABLE}}", buildToolsTable(tools));
}

/** Prepend a "Today's date" line so the model resolves relative dates correctly. */
export function withCurrentDate(prompt: string): string {
  const today = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  return `Today's date: ${today}\n\n${prompt}`;
}
