import { BookOpen, FileText, Lightbulb, User, Users } from "lucide-react";
import type { NoteCategory } from "../../types";

export const CATEGORY_CONFIG: Record<NoteCategory, { icon: typeof FileText; color: string }> = {
  general: {
    icon: FileText,
    color: "bg-gray-100 text-gray-700",
  },
  idea: {
    icon: Lightbulb,
    color: "bg-amber-50 text-amber-700",
  },
  reference: {
    icon: BookOpen,
    color: "bg-purple-50 text-purple-700",
  },
  meeting: {
    icon: Users,
    color: "bg-blue-50 text-blue-700",
  },
  personal: {
    icon: User,
    color: "bg-emerald-50 text-emerald-700",
  },
};
