import { defineConfig, devices } from "@playwright/test";

// Tools that need our server are tested against the real one, from backend/. PYTHON can point to a virtual environment.
const API_URL = "http://localhost:8100";
process.env.SERVER_TOOLS = "yes"; // as next.config.ts sets it for the site
process.env.LC_ALL ??= "C.UTF-8"; // without a language, Chromium on Linux saves Bangla file names as "download"

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  use: { baseURL: "http://localhost:3100" },
  // Tests run against the production build, because that is what visitors get.
  webServer: [
    { command: "npm run build && npx next start -p 3100", env: { API_URL }, url: "http://localhost:3100", reuseExistingServer: true, timeout: 120_000 },
    {
      command: `${process.env.PYTHON ?? "python3"} -m uvicorn app.main:app --port 8100`,
      cwd: "../backend",
      env: { JOBS_PER_VISITOR: "40", JOBS_PER_HOUR: "100000" }, // every test comes from the same address
      url: `${API_URL}/health`,
      reuseExistingServer: true,
    },
  ],
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "mobile", use: devices["Pixel 7"] },
  ],
});
