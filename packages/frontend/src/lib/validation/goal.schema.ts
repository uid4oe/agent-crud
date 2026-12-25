import { z } from "zod";
import { GOAL_CATEGORIES, GOAL_STATUSES } from "../../config";
import type { GoalCategory, GoalStatus } from "../../types";
import { optionalIsoDateSchema, titleSchema } from "./common.schema";

const GOAL_STATUS_VALUES = Object.values(GOAL_STATUSES) as [GoalStatus, ...GoalStatus[]];
const GOAL_CATEGORY_VALUES = Object.values(GOAL_CATEGORIES) as [GoalCategory, ...GoalCategory[]];

export const milestoneFormSchema = z.object({
  id: z.string().trim().min(1).optional(),
  title: z
    .string()
    .trim()
    .min(1, "Milestone title is required")
    .max(500, "Milestone title must be 500 characters or less"),
  completed: z.boolean().optional(),
});

export const goalFormSchema = z.object({
  title: titleSchema,
  description: z.string().max(10_000, "Description must be 10,000 characters or less"),
  status: z.enum(GOAL_STATUS_VALUES),
  category: z.enum(GOAL_CATEGORY_VALUES),
  targetDate: optionalIsoDateSchema,
  milestones: z.array(milestoneFormSchema).max(100, "You can add at most 100 milestones"),
});

export type GoalFormSchema = z.infer<typeof goalFormSchema>;
