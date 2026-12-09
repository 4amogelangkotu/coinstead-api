// Where the integration tests' database lives, and the guard that keeps them
// away from any real one. The tests truncate every table between cases, so
// pointing them at Supabase would wipe production data.

const DEFAULT_TEST_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:54329/coinstead_test";

export const TEST_DB_CONTAINER = "coinstead-api-test-db";
export const TEST_DB_PORT = 54329;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function assertLocalDatabaseUrl(url: string | undefined): string {
  if (!url) throw new Error("Integration tests need a database URL");
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("Integration tests were given a database URL that cannot be parsed");
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`Refusing to run integration tests against non-local database host "${host}"`);
  }
  return url;
}

// TEST_DATABASE_URL lets you use your own local Postgres instead of the Docker
// container the global setup starts. It must still be on localhost.
export function testDatabaseUrl(): string {
  return assertLocalDatabaseUrl(process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL);
}

export function usesManagedContainer(): boolean {
  return !process.env.TEST_DATABASE_URL;
}
