import { describe, expect, it } from "vitest";
import { prisma } from "../../src/config/db";
import { runDueRecurringTransactions } from "../../src/modules/recurring/recurring.service";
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
    expect(run.body.skipped).toEqual([]);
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
    const { token, user } = await registerUser(api);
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

    // Run "as of" the base date, so each rule has exactly one due occurrence.
    await runDueRecurringTransactions({ userId: user.id, now: new Date(base) });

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

  it("dates each generated transaction on its own occurrence date", async () => {
    const { token, user } = await registerUser(api);
    const account = await createAccount(api, token);
    const nextRunDate = "2026-01-15T08:00:00.000Z";
    await api.post("/recurring-transactions", { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate }, token);

    const { transactions } = await runDueRecurringTransactions({ userId: user.id, now: new Date("2026-03-20T00:00:00.000Z") });

    expect(transactions.map((t) => t.date.toISOString())).toEqual([
      "2026-01-15T08:00:00.000Z",
      "2026-02-15T08:00:00.000Z",
      "2026-03-15T08:00:00.000Z",
    ]);
    const stored = await api.get(`/transactions/${transactions[0].id}`, token);
    expect(stored.body.date).toBe(nextRunDate);
  });

  it("keeps a month-end monthly rule at month end across short months", async () => {
    const { token, user } = await registerUser(api);
    const account = await createAccount(api, token);
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: "2026-01-31T08:00:00.000Z" },
      token
    );
    expect(rule.body.anchorDay).toBe(31);

    const { transactions } = await runDueRecurringTransactions({ userId: user.id, now: new Date("2026-05-01T00:00:00.000Z") });

    expect(transactions.map((t) => t.date.toISOString().slice(0, 10))).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    const after = await api.get(`/recurring-transactions/${rule.body.id}`, token);
    expect(after.body.nextRunDate).toBe("2026-05-31T08:00:00.000Z");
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
    const { token, user } = await registerUser(api);
    const account = await createAccount(api, token);
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "MONTHLY", nextRunDate: "2026-01-20T08:00:00.000Z" },
      token
    );
    await prisma.recurringTransaction.update({ where: { id: rule.body.id }, data: { anchorDay: null } });

    await runDueRecurringTransactions({ userId: user.id, now: new Date("2026-01-20T08:00:00.000Z") });
    const after = await api.get(`/recurring-transactions/${rule.body.id}`, token);
    expect(after.body.nextRunDate).toBe("2026-02-20T08:00:00.000Z");
  });
});

describe("catching up overdue rules", () => {
  it("writes every missed occurrence in one run and moves the rule past now", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 100 });
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 10, frequency: "DAILY", nextRunDate: daysFromNow(-4.5) },
      token
    );

    const run = await api.post("/recurring-transactions/run", undefined, token);

    expect(run.body.created).toBe(5);
    expect(await balanceOf(api, token, account.id)).toBe(50);
    const next = new Date((await api.get(`/recurring-transactions/${rule.body.id}`, token)).body.nextRunDate).getTime();
    expect(next).toBeGreaterThan(Date.now());
    expect(next).toBeLessThan(Date.now() + DAY);
  });

  it("stops at the per-run cap and finishes on the next run", async () => {
    const { token, user } = await registerUser(api);
    const account = await createAccount(api, token);
    await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 1, frequency: "DAILY", nextRunDate: "2026-03-01T00:00:00.000Z" },
      token
    );
    const now = new Date("2026-03-10T12:00:00.000Z");

    const first = await runDueRecurringTransactions({ userId: user.id, now, maxOccurrencesPerRule: 3 });
    const second = await runDueRecurringTransactions({ userId: user.id, now, maxOccurrencesPerRule: 100 });

    expect(first.transactions).toHaveLength(3);
    expect(second.transactions).toHaveLength(7);
    expect(second.transactions[0].date.toISOString()).toBe("2026-03-04T00:00:00.000Z");
  });

  it("never writes an occurrence twice when runs overlap", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 100 });
    await api.post(
      "/recurring-transactions",
      { accountId: account.id, type: "EXPENSE", amount: 10, frequency: "DAILY", nextRunDate: daysFromNow(-4.5) },
      token
    );

    const runs = await Promise.all([1, 2, 3].map(() => api.post("/recurring-transactions/run", undefined, token)));

    expect(runs.reduce((sum, r) => sum + r.body.created, 0)).toBe(5);
    expect((await api.get("/transactions", token)).body.total).toBe(5);
    expect(await balanceOf(api, token, account.id)).toBe(50);
  });
});

describe("recurring transfers", () => {
  it("requires a destination on transfers and refuses one elsewhere", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token);
    const savings = await createAccount(api, token, { name: "Savings", type: "SAVINGS" });
    const category = await createCategory(api, token);
    const base = { accountId: cheque.id, amount: 100, frequency: "MONTHLY", nextRunDate: daysFromNow(1) };

    const missing = await api.post("/recurring-transactions", { ...base, type: "TRANSFER" }, token);
    const onIncome = await api.post("/recurring-transactions", { ...base, type: "INCOME", toAccountId: savings.id }, token);
    const withCategory = await api.post(
      "/recurring-transactions",
      { ...base, type: "TRANSFER", toAccountId: savings.id, categoryId: category.id },
      token
    );
    const sameAccount = await api.post("/recurring-transactions", { ...base, type: "TRANSFER", toAccountId: cheque.id }, token);

    expect(missing.status).toBe(400);
    expect(JSON.stringify(missing.body)).toContain("A transfer needs a destination account");
    expect(onIncome.status).toBe(400);
    expect(withCategory.status).toBe(400);
    expect(sameAccount.status).toBe(400);
  });

  it("refuses another user's destination account", async () => {
    const owner = await registerUser(api);
    const other = await registerUser(api);
    const mine = await createAccount(api, owner.token);
    const theirs = await createAccount(api, other.token);

    const res = await api.post(
      "/recurring-transactions",
      { accountId: mine.id, toAccountId: theirs.id, type: "TRANSFER", amount: 1, frequency: "MONTHLY", nextRunDate: daysFromNow(1) },
      owner.token
    );
    expect(res.status).toBe(404);
  });

  it("writes both linked legs and moves both balances on each run", async () => {
    const { token, user } = await registerUser(api);
    const cheque = await createAccount(api, token, { name: "Cheque", balance: 1000 });
    const card = await createAccount(api, token, { name: "Card", type: "CREDIT_CARD", balance: 800 });
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: cheque.id, toAccountId: card.id, type: "TRANSFER", amount: 300, frequency: "MONTHLY", nextRunDate: "2026-01-25T00:00:00.000Z" },
      token
    );
    expect(rule.status).toBe(201);
    expect(rule.body.toAccountId).toBe(card.id);

    const { transactions } = await runDueRecurringTransactions({ userId: user.id, now: new Date("2026-02-26T00:00:00.000Z") });

    // Two occurrences, two legs each.
    expect(transactions).toHaveLength(4);
    const [out1, in1, out2, in2] = transactions;
    expect(out1).toMatchObject({ accountId: cheque.id, type: "TRANSFER", transferDirection: "OUT", description: "Transfer to Card" });
    expect(in1).toMatchObject({ accountId: card.id, type: "TRANSFER", transferDirection: "IN", description: "Transfer from Cheque" });
    expect(out1.transferGroupId).toBe(in1.transferGroupId);
    expect(out2.transferGroupId).toBe(in2.transferGroupId);
    expect(out1.transferGroupId).not.toBe(out2.transferGroupId);
    expect(out2.date.toISOString()).toBe("2026-02-25T00:00:00.000Z");

    expect(await balanceOf(api, token, cheque.id)).toBe(400);
    expect(await balanceOf(api, token, card.id)).toBe(200);
  });

  it("skips a transfer rule without a destination instead of writing half a transfer", async () => {
    const { token, user } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 100 });
    // Only possible for rules created before destinations existed.
    const legacy = await prisma.recurringTransaction.create({
      data: { userId: user.id, accountId: account.id, type: "TRANSFER", amount: 50, frequency: "MONTHLY", nextRunDate: new Date(daysFromNow(-1)) },
    });

    const run = await api.post("/recurring-transactions/run", undefined, token);

    expect(run.body.created).toBe(0);
    expect(run.body.skipped).toEqual([{ id: legacy.id, reason: "Transfer rule has no destination account" }]);
    expect(await balanceOf(api, token, account.id)).toBe(100);
    const after = await api.get(`/recurring-transactions/${legacy.id}`, token);
    expect(after.body.nextRunDate).toBe(legacy.nextRunDate.toISOString());
  });

  it("is deleted with its destination account", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token);
    const savings = await createAccount(api, token, { name: "Savings", type: "SAVINGS" });
    const rule = await api.post(
      "/recurring-transactions",
      { accountId: cheque.id, toAccountId: savings.id, type: "TRANSFER", amount: 1, frequency: "MONTHLY", nextRunDate: daysFromNow(1) },
      token
    );

    await api.delete(`/accounts/${savings.id}`, token);

    expect((await api.get(`/recurring-transactions/${rule.body.id}`, token)).status).toBe(404);
  });
});
