import { z } from "zod";
import {
  isValidIsoDateString,
  type PaginatedResult,
  type PaginationInput,
} from "../../domain/index.js";

export const MAX_PAGINATION_OFFSET = 100_000;

export const noNullBytes = (value: string): boolean => !value.includes("\u0000");
const NO_NULL_BYTES_MESSAGE = "String must not contain null bytes";

export const uuidSchema = z.string().uuid();
export const uuidInputSchema = z.object({ id: uuidSchema });
export const bulkIdsSchema = z.array(uuidSchema).min(1).max(100);
export const bulkIdsInputSchema = z.object({ ids: bulkIdsSchema });

export const paginationInputFields = {
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).max(MAX_PAGINATION_OFFSET).default(0),
  sortOrder: z.enum(["asc", "desc"]).optional(),
};

export function extractPaginationInput(input?: {
  limit?: number;
  offset?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}): PaginationInput {
  return {
    limit: input?.limit ?? 50,
    offset: input?.offset ?? 0,
    sortBy: input?.sortBy,
    sortOrder: input?.sortOrder,
  };
}

export function serializePaginatedResult<TJson>(
  result: PaginatedResult<{ toJSON(): TJson }>,
): PaginatedResult<TJson> {
  return {
    data: result.data.map((item) => item.toJSON()),
    total: result.total,
    limit: result.limit,
    offset: result.offset,
  };
}

export const titleSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const conversationTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const descriptionSchema = z
  .string()
  .trim()
  .max(10_000)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE })
  .nullable()
  .optional();
export const noteContentSchema = z
  .string()
  .max(100_000)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const messageContentSchema = z
  .string()
  .trim()
  .min(1)
  .max(20_000)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const searchQuerySchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const tagSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(noNullBytes, { message: NO_NULL_BYTES_MESSAGE });
export const tagsSchema = z.array(tagSchema).max(50);

export const isoDateStringSchema = z.string().trim().refine(isValidIsoDateString, {
  message: "Invalid ISO 8601 date string (expected YYYY-MM-DD or full ISO timestamp)",
});
