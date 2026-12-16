import { defineConfig } from '@playwright/test';

// Starts its own backend (fresh SQLite file, offline demo model) and Angular dev server.
// Uses the locally installed Google Chrome (channel: 'chrome'), so no browser download is needed.
export default defineConfig({
  testDir: './e2e',
  testMatch: '*.spec.ts',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4300',
    channel: 'chrome',
    viewport: { width: 1500, height: 850 },
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command:
        'rm -f /tmp/agent_builder_e2e.db && cd ../backend && ' +
        'DATABASE_URL=sqlite:////tmp/agent_builder_e2e.db MODEL_PROVIDER=demo CORS_ORIGINS=http://localhost:4300 ' +
        'uv run uvicorn app.main:app --port 8100',
      url: 'http://localhost:8100/api/health',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'npx ng serve --port 4300 --proxy-config proxy.e2e.json',
      url: 'http://localhost:4300',
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
