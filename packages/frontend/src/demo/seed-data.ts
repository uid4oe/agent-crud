import type { AgentTrace, Conversation, Goal, Note, Task } from "../types";

export interface DemoMessage {
  id: string;
  conversationId: string;
  role: "user" | "model";
  content: string;
  createdAt: string;
}

export interface DemoStoreState {
  version: 1;
  tasks: Task[];
  notes: Note[];
  goals: Goal[];
  conversations: Conversation[];
  messages: Record<string, DemoMessage[]>;
}

/**
 * Compute an ISO calendar-date timestamp (YYYY-MM-DDT00:00:00.000Z) from the
 * local calendar date offset by `offsetDays`.
 */
export function localCalendarDateOffset(now: Date, offsetDays: number): string {
  const shifted = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const year = shifted.getFullYear();
  const month = String(shifted.getMonth() + 1).padStart(2, "0");
  const day = String(shifted.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}T00:00:00.000Z`;
}

function hoursAgo(now: Date, hours: number): string {
  return new Date(now.getTime() - hours * 3_600_000).toISOString();
}

function daysAgoIso(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

export function createSeedState(now: Date = new Date()): DemoStoreState {
  const tasks: Task[] = [
    // Pending (3)
    {
      id: "11111111-1111-4111-8111-111111111101",
      title: "Prepare Q2 launch presentation",
      description: "Draft slides covering roadmap milestones, metrics, and customer highlights.",
      status: "pending",
      priority: "high",
      dueDate: localCalendarDateOffset(now, 2),
      tags: ["work", "launch"],
      createdAt: daysAgoIso(now, 3),
      updatedAt: hoursAgo(now, 4),
    },
    {
      id: "11111111-1111-4111-8111-111111111102",
      title: "Write unit tests for auth module",
      description: "Cover login, logout, token refresh, and session expiry flows.",
      status: "pending",
      priority: "normal",
      dueDate: localCalendarDateOffset(now, 5),
      tags: ["engineering", "testing"],
      createdAt: daysAgoIso(now, 4),
      updatedAt: hoursAgo(now, 8),
    },
    {
      id: "11111111-1111-4111-8111-111111111105",
      title: "Update project README",
      description: "Add setup instructions, environment variables, and API overview.",
      status: "pending",
      priority: "low",
      dueDate: localCalendarDateOffset(now, 7),
      tags: ["docs", "engineering"],
      createdAt: daysAgoIso(now, 6),
      updatedAt: daysAgoIso(now, 2),
    },

    // In Progress (3)
    {
      id: "11111111-1111-4111-8111-111111111106",
      title: "Review Q1 OKR progress",
      description: "Audit engineering OKRs and update status ahead of the leadership sync.",
      status: "in_progress",
      priority: "high",
      dueDate: localCalendarDateOffset(now, -1),
      tags: ["work", "okrs"],
      createdAt: daysAgoIso(now, 6),
      updatedAt: hoursAgo(now, 2),
    },
    {
      id: "11111111-1111-4111-8111-111111111107",
      title: "Fix login redirect bug",
      description: "Return users to their last visited route instead of the default dashboard.",
      status: "in_progress",
      priority: "high",
      dueDate: localCalendarDateOffset(now, 1),
      tags: ["engineering", "bug"],
      createdAt: daysAgoIso(now, 2),
      updatedAt: hoursAgo(now, 3),
    },
    {
      id: "11111111-1111-4111-8111-111111111108",
      title: "Deploy v2.3 to staging",
      description: "Run migrations, deploy services, and smoke-test streaming chat.",
      status: "in_progress",
      priority: "normal",
      dueDate: localCalendarDateOffset(now, 0),
      tags: ["engineering", "deploy"],
      createdAt: daysAgoIso(now, 1),
      updatedAt: hoursAgo(now, 1),
    },

    // Completed (2)
    {
      id: "11111111-1111-4111-8111-111111111110",
      title: "Set up CI/CD pipeline",
      description: "Automated lint, typecheck, test, and preview build workflow on every PR.",
      status: "completed",
      priority: "high",
      dueDate: null,
      tags: ["engineering", "devops"],
      createdAt: daysAgoIso(now, 7),
      updatedAt: daysAgoIso(now, 2),
    },
    {
      id: "11111111-1111-4111-8111-111111111111",
      title: "Grocery shopping",
      description: "Oat milk, sourdough, spinach, salmon, berries, and roasted coffee beans.",
      status: "completed",
      priority: "normal",
      dueDate: localCalendarDateOffset(now, -2),
      tags: ["personal"],
      createdAt: daysAgoIso(now, 3),
      updatedAt: daysAgoIso(now, 1),
    },
  ];

  const notes: Note[] = [
    {
      id: "22222222-2222-4222-8222-222222222201",
      title: "Project architecture decisions",
      content:
        "Adopted clean hexagonal architecture:\n\n- Domain layer has zero infrastructure dependencies\n- Repository ports isolate persistence details\n- tRPC gives end-to-end type safety across queries, mutations, and streams",
      category: "general",
      tags: ["architecture", "engineering"],
      createdAt: daysAgoIso(now, 8),
      updatedAt: hoursAgo(now, 5),
    },
    {
      id: "22222222-2222-4222-8222-222222222202",
      title: "Async daily standup bot",
      content:
        "Lightweight Slack check-in assistant:\n1. Collects short daily updates from each engineer\n2. Highlights blockers and links open tasks\n3. Summarizes recurring bottlenecks weekly",
      category: "idea",
      tags: ["ai", "slack"],
      createdAt: daysAgoIso(now, 6),
      updatedAt: daysAgoIso(now, 1),
    },
    {
      id: "22222222-2222-4222-8222-222222222205",
      title: "API rate limiting strategy",
      content:
        "Sliding window backed by Redis:\n- Standard endpoints: 100 req/min\n- Streaming endpoints: 20 req/min\n- Return X-RateLimit-Remaining and Retry-After headers",
      category: "reference",
      tags: ["architecture", "api"],
      createdAt: daysAgoIso(now, 7),
      updatedAt: hoursAgo(now, 12),
    },
    {
      id: "22222222-2222-4222-8222-222222222204",
      title: "Useful PostgreSQL queries",
      content:
        "-- Top slow queries\nSELECT query, mean_exec_time, calls\nFROM pg_stat_statements\nORDER BY mean_exec_time DESC LIMIT 10;",
      category: "reference",
      tags: ["postgres", "sql"],
      createdAt: daysAgoIso(now, 10),
      updatedAt: daysAgoIso(now, 2),
    },
    {
      id: "22222222-2222-4222-8222-222222222206",
      title: "Sprint planning notes",
      content:
        "Attendees: Sarah, Mike, Jess, Carlos\n\nFocus: Polish streaming chat and workspace boards.\n- Sarah: finish auth unit tests\n- Mike: fix login redirect bug\n- Carlos: verify staging deployment",
      category: "meeting",
      tags: ["sprint", "engineering"],
      createdAt: daysAgoIso(now, 2),
      updatedAt: hoursAgo(now, 7),
    },
    {
      id: "22222222-2222-4222-8222-222222222207",
      title: "Weekly reflection",
      content:
        "Wins:\n- Smooth streaming chat and live board sync\n\nNext focus:\n- Wrap up overdue OKR review\n- Complete auth test coverage",
      category: "personal",
      tags: ["reflection", "weekly"],
      createdAt: daysAgoIso(now, 3),
      updatedAt: daysAgoIso(now, 1),
    },
  ];

  const goals: Goal[] = [
    {
      id: "33333333-3333-4333-8333-333333333301",
      title: "Run a half marathon",
      description: "Build endurance steadily and finish 21K comfortably under 2:15.",
      status: "active",
      category: "fitness",
      targetDate: localCalendarDateOffset(now, 120),
      milestones: [
        {
          id: "44444444-4444-4444-8444-444444444101",
          goalId: "33333333-3333-4333-8333-333333333301",
          title: "Run 5K without stopping",
          completed: true,
          sortOrder: 0,
          createdAt: daysAgoIso(now, 30),
        },
        {
          id: "44444444-4444-4444-8444-444444444102",
          goalId: "33333333-3333-4333-8333-333333333301",
          title: "Run 10K under 60 minutes",
          completed: true,
          sortOrder: 1,
          createdAt: daysAgoIso(now, 25),
        },
        {
          id: "44444444-4444-4444-8444-444444444103",
          goalId: "33333333-3333-4333-8333-333333333301",
          title: "Run 15K comfortably",
          completed: false,
          sortOrder: 2,
          createdAt: daysAgoIso(now, 25),
        },
        {
          id: "44444444-4444-4444-8444-444444444104",
          goalId: "33333333-3333-4333-8333-333333333301",
          title: "Finish race day under 2:15",
          completed: false,
          sortOrder: 3,
          createdAt: daysAgoIso(now, 25),
        },
      ],
      createdAt: daysAgoIso(now, 30),
      updatedAt: hoursAgo(now, 10),
    },
    {
      id: "33333333-3333-4333-8333-333333333302",
      title: "Launch side project MVP",
      description: "Ship the habit tracker web app with weekly streak summaries.",
      status: "active",
      category: "other",
      targetDate: localCalendarDateOffset(now, 60),
      milestones: [
        {
          id: "44444444-4444-4444-8444-444444444201",
          goalId: "33333333-3333-4333-8333-333333333302",
          title: "Finalize design and flows",
          completed: true,
          sortOrder: 0,
          createdAt: daysAgoIso(now, 20),
        },
        {
          id: "44444444-4444-4444-8444-444444444202",
          goalId: "33333333-3333-4333-8333-333333333302",
          title: "Build core tracking UI",
          completed: true,
          sortOrder: 1,
          createdAt: daysAgoIso(now, 18),
        },
        {
          id: "44444444-4444-4444-8444-444444444203",
          goalId: "33333333-3333-4333-8333-333333333302",
          title: "Ship backend API",
          completed: false,
          sortOrder: 2,
          createdAt: daysAgoIso(now, 18),
        },
        {
          id: "44444444-4444-4444-8444-444444444204",
          goalId: "33333333-3333-4333-8333-333333333302",
          title: "Invite first 5 beta testers",
          completed: false,
          sortOrder: 3,
          createdAt: daysAgoIso(now, 18),
        },
      ],
      createdAt: daysAgoIso(now, 20),
      updatedAt: hoursAgo(now, 18),
    },
    {
      id: "33333333-3333-4333-8333-333333333303",
      title: "Meditate daily for 30 days",
      description: "Ten calm minutes each morning before checking email.",
      status: "active",
      category: "mindfulness",
      targetDate: localCalendarDateOffset(now, 30),
      milestones: [
        {
          id: "44444444-4444-4444-8444-444444444301",
          goalId: "33333333-3333-4333-8333-333333333303",
          title: "Complete first 7-day streak",
          completed: true,
          sortOrder: 0,
          createdAt: daysAgoIso(now, 12),
        },
        {
          id: "44444444-4444-4444-8444-444444444302",
          goalId: "33333333-3333-4333-8333-333333333303",
          title: "Reach 14-day streak",
          completed: false,
          sortOrder: 1,
          createdAt: daysAgoIso(now, 12),
        },
        {
          id: "44444444-4444-4444-8444-444444444303",
          goalId: "33333333-3333-4333-8333-333333333303",
          title: "Complete full 30 days",
          completed: false,
          sortOrder: 2,
          createdAt: daysAgoIso(now, 12),
        },
      ],
      createdAt: daysAgoIso(now, 12),
      updatedAt: daysAgoIso(now, 1),
    },
    {
      id: "33333333-3333-4333-8333-333333333304",
      title: "Cook 3 new recipes per week",
      description: "Expand weeknight meals and prep healthy lunches in advance.",
      status: "active",
      category: "nutrition",
      targetDate: localCalendarDateOffset(now, 45),
      milestones: [
        {
          id: "44444444-4444-4444-8444-444444444401",
          goalId: "33333333-3333-4333-8333-333333333304",
          title: "Try 10 new recipes",
          completed: true,
          sortOrder: 0,
          createdAt: daysAgoIso(now, 16),
        },
        {
          id: "44444444-4444-4444-8444-444444444402",
          goalId: "33333333-3333-4333-8333-333333333304",
          title: "Master 5 go-to weekday meals",
          completed: false,
          sortOrder: 1,
          createdAt: daysAgoIso(now, 16),
        },
      ],
      createdAt: daysAgoIso(now, 16),
      updatedAt: daysAgoIso(now, 2),
    },
    {
      id: "33333333-3333-4333-8333-333333333305",
      title: "Improve sleep schedule",
      description: "Asleep by 11:00 PM and awake by 7:00 AM with screens off at 10:00 PM.",
      status: "completed",
      category: "sleep",
      targetDate: localCalendarDateOffset(now, -5),
      milestones: [
        {
          id: "44444444-4444-4444-8444-444444444501",
          goalId: "33333333-3333-4333-8333-333333333305",
          title: "Consistent 7 AM wake alarm",
          completed: true,
          sortOrder: 0,
          createdAt: daysAgoIso(now, 24),
        },
        {
          id: "44444444-4444-4444-8444-444444444502",
          goalId: "33333333-3333-4333-8333-333333333305",
          title: "Maintain rhythm for 2 full weeks",
          completed: true,
          sortOrder: 1,
          createdAt: daysAgoIso(now, 24),
        },
      ],
      createdAt: daysAgoIso(now, 24),
      updatedAt: daysAgoIso(now, 5),
    },
    {
      id: "33333333-3333-4333-8333-333333333306",
      title: "100-day cold plunge challenge",
      description: "Paused to prioritize half-marathon training and recovery sleep.",
      status: "abandoned",
      category: "fitness",
      targetDate: localCalendarDateOffset(now, -12),
      milestones: [
        {
          id: "44444444-4444-4444-8444-444444444601",
          goalId: "33333333-3333-4333-8333-333333333306",
          title: "Complete first 14 days",
          completed: true,
          sortOrder: 0,
          createdAt: daysAgoIso(now, 35),
        },
        {
          id: "44444444-4444-4444-8444-444444444602",
          goalId: "33333333-3333-4333-8333-333333333306",
          title: "Reach 50 consecutive days",
          completed: false,
          sortOrder: 1,
          createdAt: daysAgoIso(now, 35),
        },
      ],
      createdAt: daysAgoIso(now, 35),
      updatedAt: daysAgoIso(now, 12),
    },
  ];

  const conv1Id = "55555555-5555-4555-8555-555555555501";
  const conv2Id = "55555555-5555-4555-8555-555555555502";

  const urgentTasks = [tasks[3], tasks[5], tasks[4]]; // OKR (overdue), Deploy (today), Login bug (tomorrow)

  const conversations: Conversation[] = [
    {
      id: conv1Id,
      title: "Sprint priorities",
      summary: null,
      createdAt: hoursAgo(now, 5),
      updatedAt: hoursAgo(now, 2),
    },
    {
      id: conv2Id,
      title: "Weekly snapshot",
      summary: null,
      createdAt: daysAgoIso(now, 1),
      updatedAt: hoursAgo(now, 12),
    },
  ];

  const conv1Trace: AgentTrace = {
    version: 1,
    routedAgent: "TaskAgent",
    rationale: "Task listing intent routed to TaskAgent",
    crossDomain: false,
    totalDurationMs: 22,
    tools: [
      {
        id: "seed-tool-1",
        toolName: "list_tasks",
        agentName: "TaskAgent",
        domain: "task",
        access: "read",
        crossDomain: false,
        argsSummary: "status=in_progress, sortBy=dueDate",
        resultSummary: "3 in-progress tasks",
        status: "ok",
        durationMs: 18,
      },
    ],
  };

  const conv2Trace: AgentTrace = {
    version: 1,
    routedAgent: "RouterAgent",
    rationale: "Multi-domain overview across tasks, notes, and goals",
    crossDomain: true,
    totalDurationMs: 48,
    tools: [
      {
        id: "seed-tool-2",
        toolName: "list_tasks",
        agentName: "RouterAgent",
        domain: "task",
        access: "read",
        crossDomain: true,
        argsSummary: "all tasks",
        resultSummary: "8 tasks (6 open, 1 overdue)",
        status: "ok",
        durationMs: 16,
      },
      {
        id: "seed-tool-3",
        toolName: "list_notes",
        agentName: "RouterAgent",
        domain: "note",
        access: "read",
        crossDomain: true,
        argsSummary: "all notes",
        resultSummary: "6 notes across 5 categories",
        status: "ok",
        durationMs: 14,
      },
      {
        id: "seed-tool-4",
        toolName: "list_goals",
        agentName: "RouterAgent",
        domain: "goal",
        access: "read",
        crossDomain: true,
        argsSummary: "status=active",
        resultSummary: "4 active goals",
        status: "ok",
        durationMs: 14,
      },
    ],
  };

  const messages: Record<string, DemoMessage[]> = {
    [conv1Id]: [
      {
        id: "66666666-6666-4666-8666-666666666601",
        conversationId: conv1Id,
        role: "user",
        content: "What should I tackle first from my in-progress tasks?",
        createdAt: hoursAgo(now, 2.1),
      },
      {
        id: "66666666-6666-4666-8666-666666666602",
        conversationId: conv1Id,
        role: "model",
        content: [
          "<routing-info>TaskAgent</routing-info>",
          "You have 3 tasks in progress, starting with one overdue item:",
          "",
          "- **Review Q1 OKR progress** — High, 1 day overdue",
          "- **Deploy v2.3 to staging** — Due today",
          "- **Fix login redirect bug** — High, due tomorrow",
          "",
          "Wrap up the OKR review first, then run the staging deploy before end of day.",
          "",
          ...urgentTasks.map((t) => `<task-card>${JSON.stringify(t)}</task-card>`),
          "",
          `<agent-trace>${JSON.stringify(conv1Trace)}</agent-trace>`,
        ].join("\n"),
        createdAt: hoursAgo(now, 2),
      },
    ],
    [conv2Id]: [
      {
        id: "66666666-6666-4666-8666-666666666603",
        conversationId: conv2Id,
        role: "user",
        content: "Give me a quick snapshot across my tasks, notes, and goals.",
        createdAt: hoursAgo(now, 12.1),
      },
      {
        id: "66666666-6666-4666-8666-666666666604",
        conversationId: conv2Id,
        role: "model",
        content: [
          "<routing-info>RouterAgent</routing-info>",
          "Here is where your workspace stands today:",
          "",
          "- **Tasks:** 6 open (1 overdue: **Review Q1 OKR progress**) and 2 completed",
          "- **Notes:** 6 notes across all categories, most recently **Project architecture decisions**",
          "- **Goals:** 4 active — **Run a half marathon** (50%) and **Launch side project MVP** (50%) are furthest along",
          "",
          `<task-card>${JSON.stringify(tasks[3])}</task-card>`,
          `<note-card>${JSON.stringify(notes[0])}</note-card>`,
          `<goal-card>${JSON.stringify(goals[0])}</goal-card>`,
          "",
          `<agent-trace>${JSON.stringify(conv2Trace)}</agent-trace>`,
        ].join("\n"),
        createdAt: hoursAgo(now, 12),
      },
    ],
  };

  return {
    version: 1,
    tasks,
    notes,
    goals,
    conversations,
    messages,
  };
}
