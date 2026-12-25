import { z } from "zod";
import { NOTE_CATEGORIES } from "../../config";
import type { NoteCategory } from "../../types";
import { tagsInputSchema, titleSchema } from "./common.schema";

const NOTE_CATEGORY_VALUES = Object.values(NOTE_CATEGORIES) as [NoteCategory, ...NoteCategory[]];

export const noteFormSchema = z.object({
  title: titleSchema,
  content: z.string().max(100_000, "Content must be 100,000 characters or less"),
  category: z.enum(NOTE_CATEGORY_VALUES),
  tags: tagsInputSchema,
});

export type NoteFormSchema = z.infer<typeof noteFormSchema>;
