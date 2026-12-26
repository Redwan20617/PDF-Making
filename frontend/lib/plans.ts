export type Plan = {
  name: string;
  audience: string;
  available: boolean;
  features: string[];
};

// Descriptions only. Real limits will come from the database and be enforced by the backend (Phase 7).
export const PLANS: Plan[] = [
  {
    name: "Free",
    audience: "For occasional document work",
    available: true,
    features: [
      "Every tool that is live today",
      "No account needed",
      "Daily limits only for tools that run on our servers, once they launch",
    ],
  },
  {
    name: "Premium",
    audience: "For people who work with documents every day",
    available: false,
    features: [
      "Larger files and higher limits",
      "Batch processing and saved workflows",
      "OCR and advanced conversion",
      "AI chat, summaries and translation",
      "Priority processing, no ads",
    ],
  },
  {
    name: "Business",
    audience: "For teams that share documents",
    available: false,
    features: [
      "Everything in Premium",
      "Shared workspaces and team roles",
      "One bill for the whole team",
      "API access and usage reports",
    ],
  },
];
