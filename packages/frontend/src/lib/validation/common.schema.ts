import { z } from "zod";
import { isValidIsoDate } from "../date";
import { parseTags } from "../utils";

// Strict CSP (`script-src 'self'`) forbids Zod v4's `new Function("")` JIT probe.
z.config({ jitless: true });

export const titleSchema = z
  .string()
  .trim()
  .min(1, "Title is required")
  .max(500, "Title must be 500 characters or less");

export const optionalIsoDateSchema = z
  .string()
  .refine((val) => val.trim() === "" || isValidIsoDate(val), {
    message: "Please enter a valid date",
  });

export const tagsInputSchema = z
  .string()
  .refine((val) => parseTags(val).length <= 50, {
    message: "You can add at most 50 tags",
  })
  .refine((val) => parseTags(val).every((tag) => tag.length <= 100), {
    message: "Each tag must be 100 characters or less",
  });
