import type { LucideIcon } from "lucide-react";
import {
  AlertCircle,
  CalendarDays,
  Flame,
  Lightbulb,
  ListChecks,
  NotebookPen,
  Search,
  Target,
} from "lucide-react";

export interface Suggestion {
  icon: LucideIcon;
  title: string;
  prompt: string;
  description?: string;
}

export interface QuickAction {
  icon: LucideIcon;
  label: string;
  prompt: string;
  color: string;
}

export const PRIMARY_SUGGESTIONS: Suggestion[] = [
  {
    icon: CalendarDays,
    title: "Plan my week",
    description: "Tasks, notes & goals",
    prompt:
      "Summarize what I need to do this week across tasks, notes, and goals. Include overdue items, upcoming deadlines, and goal progress.",
  },
  {
    icon: ListChecks,
    title: "Create a task",
    description: "With priority & due date",
    prompt:
      "Create a high-priority task called 'Finalize Q2 launch checklist' due in 3 days with tags 'launch' and 'work'",
  },
  {
    icon: Lightbulb,
    title: "Capture an idea",
    description: "Save a new note",
    prompt:
      "Save an idea note titled 'Voice-first meeting action extractor' about turning quick voice memos into structured tasks and follow-ups",
  },
  {
    icon: Target,
    title: "Track a goal",
    description: "With milestones",
    prompt:
      "Create a fitness goal to 'Do 50 pushups' with milestones for 10, 20, 30, 40, and 50 pushups",
  },
];

export const QUICK_ACTIONS: QuickAction[] = [
  {
    icon: AlertCircle,
    label: "What's overdue?",
    prompt: "What tasks are overdue right now?",
    color: "text-red-500",
  },
  {
    icon: Flame,
    label: "High priority",
    prompt: "Show my open high-priority tasks",
    color: "text-amber-500",
  },
  {
    icon: Search,
    label: "Search everything",
    prompt: "Search everything related to engineering",
    color: "text-slate-500",
  },
  {
    icon: NotebookPen,
    label: "Meeting notes",
    prompt:
      "Create a meeting note for today's sprint planning with attendees, decisions, and action items",
    color: "text-violet-500",
  },
  {
    icon: Target,
    label: "Goal progress",
    prompt: "Show my active goals progress",
    color: "text-emerald-600",
  },
  {
    icon: CalendarDays,
    label: "Weekly review",
    prompt: "Give me a weekly review across my tasks, notes, and active goals",
    color: "text-blue-500",
  },
];
