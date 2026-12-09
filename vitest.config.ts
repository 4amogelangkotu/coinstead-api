import { defineConfig } from "vitest/config";

// Production runs on Vercel in UTC; pin tests to the same zone so date logic
// behaves the same on every machine.
process.env.TZ = "UTC";

// Unit tests: pure logic only, no database. DATABASE_URL points at a closed
// local port so anything that reaches Prisma by mistake fails fast instead of
// falling back to the real database configured in .env.
export default defineConfig({
  test: {
    include: ["test/unit/**/*.test.ts"],
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://unit-tests@127.0.0.1:1/no-database",
      DIRECT_URL: "postgresql://unit-tests@127.0.0.1:1/no-database",
      JWT_SECRET: "unit-test-secret",
    },
  },
});
