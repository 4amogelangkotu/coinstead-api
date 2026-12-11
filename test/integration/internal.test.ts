import { describe, expect, it } from "vitest";
import { keepDatabaseAwake } from "../../src/jobs/keepDatabaseAwake";
import { balanceOf, createAccount, registerUser, useTestApi } from "./helpers";

const api = useTestApi();

// Set for the integration run in vitest.integration.config.ts.
const secret = process.env.CRON_SECRET!;

function postInternal(path: string, authorization?: string) {
  return fetch(`${api.origin()}/internal/${path}`, {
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

describe.each(["keep-alive", "run-recurring"])("POST /internal/%s secret check", (path) => {
  it("runs with the right secret", async () => {
    const res = await postInternal(path, `Bearer ${secret}`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe("ok");
  });

  it("refuses a missing or wrong secret", async () => {
    expect((await postInternal(path)).status).toBe(401);
    expect((await postInternal(path, "Bearer wrong-secret-of-some-length")).status).toBe(401);
    expect((await postInternal(path, secret)).status).toBe(401);
  });

  it("refuses everything when CRON_SECRET is unset or too short", async () => {
    const saved = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      expect((await postInternal(path, "Bearer ")).status).toBe(401);
      expect((await postInternal(path, "Bearer undefined")).status).toBe(401);

      process.env.CRON_SECRET = "short";
      expect((await postInternal(path, "Bearer short")).status).toBe(401);
    } finally {
      process.env.CRON_SECRET = saved;
    }
  });
});

describe("POST /internal/run-recurring", () => {
  it("runs every user's due rules and reports counts only", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const yesterday = new Date(Date.now() - DAY).toISOString();
    const alice = await registerUser(api);
    const bob = await registerUser(api);
    const aliceAccount = await createAccount(api, alice.token, { balance: 100 });
    const bobAccount = await createAccount(api, bob.token, { balance: 100 });
    for (const [token, accountId] of [
      [alice.token, aliceAccount.id],
      [bob.token, bobAccount.id],
    ]) {
      await api.post("/recurring-transactions", { accountId, type: "EXPENSE", amount: 10, frequency: "MONTHLY", nextRunDate: yesterday }, token);
    }

    const unauthorised = await postInternal("run-recurring");
    expect(unauthorised.status).toBe(401);
    expect(await balanceOf(api, alice.token, aliceAccount.id)).toBe(100);

    const res = await postInternal("run-recurring", `Bearer ${secret}`);
    expect(await res.json()).toEqual({ status: "ok", created: 2, skipped: 0 });
    expect(await balanceOf(api, alice.token, aliceAccount.id)).toBe(90);
    expect(await balanceOf(api, bob.token, bobAccount.id)).toBe(90);
  });

  it("leaves the /api/v1 routes working alongside it", async () => {
    expect((await api.get("/accounts")).status).toBe(401);
  });
});
