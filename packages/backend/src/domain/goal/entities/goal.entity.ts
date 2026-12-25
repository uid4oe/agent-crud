import type { GoalCategory, GoalProps, GoalStatus, MilestoneProps } from "../types.js";

export class Goal {
  private constructor(private readonly props: GoalProps) {}

  static reconstitute(props: GoalProps): Goal {
    return new Goal(props);
  }

  get id(): string {
    return this.props.id;
  }

  get title(): string {
    return this.props.title;
  }

  get description(): string | null {
    return this.props.description;
  }

  get status(): GoalStatus {
    return this.props.status;
  }

  get category(): GoalCategory {
    return this.props.category;
  }

  get targetDate(): Date | null {
    return this.props.targetDate;
  }

  get milestones(): MilestoneProps[] {
    return [...this.props.milestones];
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  get progress(): { completed: number; total: number; percentage: number } {
    const total = this.props.milestones.length;
    if (total === 0) return { completed: 0, total: 0, percentage: 0 };
    const completed = this.props.milestones.filter((m) => m.completed).length;
    return {
      completed,
      total,
      percentage: Math.round((completed / total) * 100),
    };
  }

  toJSON(): GoalProps {
    return {
      ...this.props,
      milestones: [...this.props.milestones],
    };
  }
}
