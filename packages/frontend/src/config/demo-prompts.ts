export interface DemoStep {
  label: string;
  prompt: string;
  delayAfterResponse: number;
}

export const AUTO_DEMO_CONVERSATION_TITLE = "Stockholm Trip Demo";

export const AUTO_DEMO_ENTITY_TITLES = {
  tasks: ["Book flight to Stockholm"],
  notes: ["Sweden Trip Packing List"],
  goals: ["Learn Swedish Basics"],
} as const;

export const DEMO_STEPS: DemoStep[] = [
  {
    label: "Create a task",
    prompt:
      'Create a high priority task called "Book flight to Stockholm" due next Friday with tags "travel" and "planning"',
    delayAfterResponse: 4400,
  },
  {
    label: "Save a note",
    prompt:
      'Save a note titled "Sweden Trip Packing List" with content "Passport, warm layers, waterproof jacket, comfortable walking shoes, camera, portable charger" in the personal category',
    delayAfterResponse: 4400,
  },
  {
    label: "Track a goal",
    prompt:
      'Create a goal called "Learn Swedish Basics" with milestones: learn common greetings, practice ordering fika, hold a simple conversation, navigate Stockholm in Swedish',
    delayAfterResponse: 4600,
  },
  {
    label: "Complete a milestone",
    prompt: 'Mark the "learn common greetings" milestone as complete',
    delayAfterResponse: 4200,
  },
  {
    label: "Search across workspace",
    prompt: "What tasks, notes, and goals do I have related to Sweden?",
    delayAfterResponse: 4800,
  },
  {
    label: "Update the note",
    prompt:
      'Update the "Sweden Trip Packing List" note — add "thermal socks and a beanie" to the content',
    delayAfterResponse: 4200,
  },
  {
    label: "Complete the task",
    prompt: 'Mark "Book flight to Stockholm" as done',
    delayAfterResponse: 4000,
  },
];
