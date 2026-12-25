import { z } from "zod";
import { TASK_PRIORITIES, TASK_STATUSES } from "../../config";
import { optionalIsoDateSchema, tagsInputSchema, titleSchema } from "./common.schema";

export const taskFormSchema = z.object({
  title: titleSchema,
  description: z.string().max(10_000, "Description must be 10,000 characters or less"),
  status: z.enum([TASK_STATUSES.PENDING, TASK_STATUSES.IN_PROGRESS, TASK_STATUSES.COMPLETED]),
  priority: z.enum([TASK_PRIORITIES.LOW, TASK_PRIORITIES.NORMAL, TASK_PRIORITIES.HIGH]),
  dueDate: optionalIsoDateSchema.optional(),
  tags: tagsInputSchema,
});

export type TaskFormSchema = z.infer<typeof taskFormSchema>;
