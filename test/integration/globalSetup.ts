import { execSync, spawnSync } from "node:child_process";
import { TEST_DB_CONTAINER, TEST_DB_PORT, testDatabaseUrl, usesManagedContainer } from "./testDatabase";

function docker(args: string[]) {
  return spawnSync("docker", args, { encoding: "utf8" });
}

function waitForPostgres(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // -h 127.0.0.1 forces TCP: the image's first-boot init server listens on the
    // Unix socket only, so this stays false until the real server is up.
    const probe = docker(["exec", TEST_DB_CONTAINER, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", "coinstead_test"]);
    if (probe.status === 0) return;
    execSync(process.platform === "win32" ? "ping -n 2 127.0.0.1 >NUL" : "sleep 1");
  }
  throw new Error(`Test Postgres container did not become ready within ${timeoutMs / 1000}s`);
}

export default function setup() {
  const url = testDatabaseUrl();

  if (usesManagedContainer()) {
    docker(["rm", "-f", TEST_DB_CONTAINER]);
    const run = docker([
      "run", "-d", "--rm",
      "--name", TEST_DB_CONTAINER,
      "-e", "POSTGRES_PASSWORD=postgres",
      "-e", "POSTGRES_DB=coinstead_test",
      "-p", `${TEST_DB_PORT}:5432`,
      "postgres:16-alpine",
    ]);
    if (run.status !== 0) {
      throw new Error(`Could not start the test Postgres container (is Docker running?)\n${run.stderr}`);
    }
    waitForPostgres();
  }

  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
  });

  return () => {
    if (usesManagedContainer() && !process.env.KEEP_TEST_DB) docker(["stop", TEST_DB_CONTAINER]);
  };
}
