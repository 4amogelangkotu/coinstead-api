import { describe, expect, it } from "vitest";
import { prisma } from "../../src/config/db";
import { balanceOf, createAccount, createCategory, registerUser, useTestApi } from "./helpers";

const api = useTestApi();

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();

describe("recurring transactions", () => {
  it("runs due, active rules only, updating balances", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 1000 });

    const rule = (body: object) =>
      api.post("/recurring-transactions", { accountId: account.id, frequency: "MONTHLY", ...body }, token);
    await rule({ type: "INCOME", amount: 500, description: "Salary", nextRunDate: daysFromNow(-1) });
    await rule({ type: "EXPENSE", amount: 200, description: "Rent", nextRunDate: daysFromNow(-1) });
    await rule({ type: "EXPENSE", amount: 999, description: "Not due yet", nextRunDate: daysFromNow(5) });
    const paused = await rule({ type: "EXPENSE", amount: 999, description: "Paused", nextRunDate: daysFromNow(-1) });
    await api.patch(`/recurring-transactions/${paused.body.id}`, { active: false }, token);

    const run = await api.post("/recurring-transactions/run", undefined, token);

    expect(run.status).toBe(200);
    expect(run.body.created).toBe(2);
    expect(run.body.transactions.map((t: { description: string }) => t.description).sort()).toEqual(["Rent", "Salary"]);
    expect(await balanceOf(api, token, account.id)).toBe(1300);
  });

  it("advances nextRunDate so an immediate second run creates nothing", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const start = new Date(Date.now() - DAY);
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 10, frequency: "WEEKLY", nextRunDate: start.toISOString() },
      token
    );

    await api.post("/recurring-transactions/run", undefined, token);
    const second = await api.post("/recurring-transactions/run", undefined, token);

    expect(second.body.created).toBe(0);
    const after = await api.get(`/recurring-transactions/${rule.body.id}`, token);
    expect(new Date(after.body.nextRunDate).getTime()).toBe(start.getTime() + 7 * DAY);
  });

  it("advances by each frequency", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const base = "2026-01-15T08:00:00.000Z";
    const expected: Record<string, string> = {
      DAILY: "2026-01-16T08:00:00.000Z",
      WEEKLY: "2026-01-22T08:00:00.000Z",
      MONTHLY: "2026-02-15T08:00:00.000Z",
      YEARLY: "2027-01-15T08:00:00.000Z",
    };

    const ids: Record<string, string> = {};
    for (const frequency of Object.keys(expected)) {
      const res = await api.post(
        "/recurring-transactions",
        { accountId: account.id, type: "EXPENSE", amount: 1, frequency, nextRunDate: base },
        token
      );
      ids[frequency] = res.body.id;
    }

    await api.post("/recurring-transactions/run", undefined, token);

    for (const [frequency, next] of Object.entries(expected)) {
      const rule = await api.get(`/recurring-transactions/${ids[frequency]}`, token);
      expect(rule.body.nextRunDate, frequency).toBe(next);
    }
  });

  it("refuses another user's account, and hides rules from other users", async () => {
    const owner = await registerUser(api);
    const other = await registerUser(api);
    const theirs = await createAccount(api, other.token);
    const mine = await createAccount(api, owner.token);

    const onTheirs = await api.post(
      "/recurring-transactions",
      { accountId: theirs.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: daysFromNow(-1) },
      owner.token
    );
    expect(onTheirs.status).toBe(404);

    const rule = await api.post(
      "/recurring-transactions",
      { accountId: mine.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: daysFromNow(-1) },
      owner.token
    );
    expect((await api.get(`/recurring-transactions/${rule.body.id}`, other.token)).status).toBe(404);
    expect((await api.post("/recurring-transactions/run", undefined, other.token)).body.created).toBe(0);
  });

  it("refuses another user's category", async () => {
    const owner = await registerUser(api);
    const other = await registerUser(api);
    const account = await createAccount(api, owner.token);
    const theirCategory = await createCategory(api, other.token);

    const res = await api.post(
      "/recurring-transactions",
      { accountId: account.id, categoryId: theirCategory.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: daysFromNow(1) },
      owner.token
    );
    expect(res.status).toBe(404);
  });

  it("still accepts the user's own category", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const category = await createCategory(api, token);

    const res = await api.post(
      "/recurring-transactions",
      { accountId: account.id, categoryId: category.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: daysFromNow(1) },
      token
    );
    expect(res.status).toBe(201);
    expect(res.body.categoryId).toBe(category.id);
  });

  it("dates the generated transaction on the rule's nextRunDate", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const nextRunDate = "2026-01-15T08:00:00.000Z";
    await api.post("/recurring-transactions", { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate }, token);

    const run = await api.post("/recurring-transactions/run", undefined, token);
    expect(run.body.transactions[0].date).toBe(nextRunDate);

    const stored = await api.get(`/transactions/${run.body.transactions[0].id}`, token);
    expect(stored.body.date).toBe(nextRunDate);
  });

  it("keeps a month-end monthly rule at month end across short months", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: "2026-01-31T08:00:00.000Z" },
      token
    );
    expect(rule.body.anchorDay).toBe(31);

    // Each run advances one occurrence; all of these are in the past, so each run fires.
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      await api.post("/recurring-transactions/run", undefined, token);
      seen.push((await api.get(`/recurring-transactions/${rule.body.id}`, token)).body.nextRunDate);
    }
    expect(seen).toEqual(["2026-02-28T08:00:00.000Z", "2026-03-31T08:00:00.000Z", "2026-04-30T08:00:00.000Z"]);
  });

  it("re-anchors a rule when its next run date is edited", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: "2026-01-31T08:00:00.000Z" },
      token
    );

    const edited = await api.patch(`/recurring-transactions/${rule.body.id}`, { nextRunDate: "2026-01-15T08:00:00.000Z" }, token);
    expect(edited.body.anchorDay).toBe(15);

    const renamed = await api.patch(`/recurring-transactions/${rule.body.id}`, { description: "Gym" }, token);
    expect(renamed.body.anchorDay).toBe(15);
  });

  it("falls back to the run date's own day for rules created before anchors existed", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: "2026-01-20T08:00:00.000Z" },
      token
    );
    await prisma.recurringTransaction.update({ where: { id: rule.body.id }, data: { anchorDay: null } });

    await api.post("/recurring-transactions/run", undefined, token);
    const after = await api.get(`/recurring-transactions/${rule.body.id}`, token);
    expect(after.body.nextRunDate).toBe("2026-02-20T08:00:00.000Z");
  });

  // ---- Known gaps that need a design decision before they can be fixed.

  // Backlog: a TRANSFER rule creates one leg with no matching leg and adds the
  // amount to the account. Fix is a design choice (block the type, or add a
  // destination account and create two legs).
  it.todo("does not create a one-legged transfer from a TRANSFER rule");

  // Backlog: there is no scheduler, and each run advances a rule by one period,
  // so a rule several periods overdue needs several runs to catch up.
  it.todo("catches up every missed period of an overdue rule in one run");
});
