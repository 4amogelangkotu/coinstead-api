import { describe, expect, it } from "vitest";
import { keepDatabaseAwake } from "../../src/jobs/keepDatabaseAwake";
import { registerUser, useTestApi } from "./helpers";

const api = useTestApi();

// Set for the integration run in vitest.integration.config.ts.
const secret = process.env.CRON_SECRET!;

function postKeepAlive(authorization?: string) {
  return fetch(`${api.origin()}/internal/keep-alive`, {
    method: "POST",
    headers: authorization ? { Authorization: authorization } : {},
  });
}

describe("keepDatabaseAwake", () => {
  it("runs a real query and reports the user count", async () => {
    expect(await keepDatabaseAwake()).toEqual({ users: 0 });

    await registerUser(api);
    await registerUser(api);

    expect(await keepDatabaseAwake()).toEqual({ users: 2 });
  });
});

describe("POST /internal/keep-alive", () => {
  it("runs with the right secret and reveals nothing else", async () => {
    const res = await postKeepAlive(`Bearer ${secret}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });

  it("refuses a missing or wrong secret", async () => {
    expect((await postKeepAlive()).status).toBe(401);
    expect((await postKeepAlive("Bearer wrong-secret-of-some-length")).status).toBe(401);
    expect((await postKeepAlive(secret)).status).toBe(401);
  });

  it("refuses everything when CRON_SECRET is unset or too short", async () => {
    const saved = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      expect((await postKeepAlive("Bearer ")).status).toBe(401);
      expect((await postKeepAlive("Bearer undefined")).status).toBe(401);

      process.env.CRON_SECRET = "short";
      expect((await postKeepAlive("Bearer short")).status).toBe(401);
    } finally {
      process.env.CRON_SECRET = saved;
    }
  });

  it("leaves the /api/v1 routes working alongside it", async () => {
    expect((await api.get("/accounts")).status).toBe(401);
  });
});
