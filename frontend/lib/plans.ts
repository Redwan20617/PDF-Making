export type Plan = {
  name: string;
  audience: string;
  available: boolean;
  features: string[];
};

// Tools that run in the browser stay free and unlimited. Limits and payment only apply to tools that need a server.
// Descriptions only. Real limits will come from the database and be enforced by the backend (Phase 7).
export const PLANS: Plan[] = [
  {
    name: "Free",
    audience: "For occasional document work",
    available: true,
    features: [
      "Every tool that runs in your browser, as often as you like",
      "No account needed",
      "Fair-use limits only for tools that run on our servers",
    ],
  },
  {
    name: "Premium",
    audience: "For people who work with documents every day",
    available: false,
    features: [
      "Larger files and higher limits for tools that run on our servers",
      "Batch processing and saved workflows",
      "Scans to Word and Excel, and advanced conversion",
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
