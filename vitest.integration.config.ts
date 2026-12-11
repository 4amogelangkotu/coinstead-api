import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./test/integration/testDatabase";

process.env.TZ = "UTC";

// Integration tests: the real Express app against a throwaway Postgres in
// Docker (see test/integration/globalSetup.ts). testDatabaseUrl() throws for
// any non-local host. These variables are set before src/config/env.ts loads
// .env, and dotenv never overrides a variable that is already set.
const databaseUrl = testDatabaseUrl();

export default defineConfig({
  test: {
    include: ["test/integration/**/*.test.ts"],
    globalSetup: ["test/integration/globalSetup.ts"],
    // Every file shares one database and truncates it between tests.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 120_000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: databaseUrl,
      DIRECT_URL: databaseUrl,
      JWT_SECRET: "integration-test-secret",
      JWT_EXPIRES_IN: "1h",
      CRON_SECRET: "integration-test-cron-secret",
      ANTHROPIC_API_KEY: "",
    },
  },
});
