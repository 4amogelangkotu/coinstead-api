import { afterEach, describe, expect, it, vi } from "vitest";
import { prisma } from "../../src/config/db";
import { listBudgetsWithProgress } from "../../src/modules/budgets/budgets.service";
import { createAccount, createCategory, registerUser, useTestApi } from "./helpers";

const api = useTestApi();

// Friday 11 December 2026, mid-afternoon UTC. Its Monday-start week runs
// Mon 7 Dec to Sun 13 Dec.
const NOW = new Date("2026-12-11T14:00:00.000Z");

async function setUp() {
  const { token, user } = await registerUser(api);
  const account = await createAccount(api, token, { balance: 10000 });
  const groceries = await createCategory(api, token, { name: "Groceries" });
  const fuel = await createCategory(api, token, { name: "Fuel" });
  return { token, userId: user.id as string, account, groceries, fuel };
}

function spend(token: string, accountId: string, categoryId: string, amount: number, date: string) {
  return api.post("/transactions", { accountId, categoryId, type: "EXPENSE", amount, date }, token);
}

function createBudget(token: string, body: object) {
  return api.post("/budgets", { name: "Budget", amount: 1000, ...body }, token);
}

async function progress(userId: string, name: string, now = NOW) {
  const budgets = await listBudgetsWithProgress(userId, now);
  const budget = budgets.find((b) => b.name === name);
  if (!budget) throw new Error(`no budget named ${name}`);
  return budget;
}

describe("budget periods", () => {
  it("starts weeks on Monday", async () => {
    const { token, userId, account, groceries } = await setUp();
    await createBudget(token, { name: "Weekly", categoryIds: [groceries.id], period: "WEEKLY", startDate: "2026-01-01T00:00:00.000Z" });
    await spend(token, account.id, groceries.id, 40, "2026-12-06T10:00:00.000Z"); // Sunday: last week
    await spend(token, account.id, groceries.id, 25, "2026-12-07T00:00:00.000Z"); // Monday: this week
    await spend(token, account.id, groceries.id, 10, "2026-12-11T09:00:00.000Z"); // Friday: this week

    const weekly = await progress(userId, "Weekly");

    expect(weekly.currentPeriod.start.toISOString()).toBe("2026-12-07T00:00:00.000Z");
    expect(weekly.currentPeriod.end.toISOString()).toBe("2026-12-14T00:00:00.000Z");
    expect(weekly.spent).toBe(35);
  });

  it("treats Sunday as the end of the week, not the start of the next", async () => {
    const { token, userId, groceries } = await setUp();
    await createBudget(token, { name: "Weekly", categoryIds: [groceries.id], period: "WEEKLY", startDate: "2026-01-01T00:00:00.000Z" });

    const onSunday = await progress(userId, "Weekly", new Date("2026-12-13T20:00:00.000Z"));

    expect(onSunday.currentPeriod.start.toISOString()).toBe("2026-12-07T00:00:00.000Z");
  });

  it("uses the calendar day, month and year for other recurring periods", async () => {
    const { token, userId, groceries, fuel } = await setUp();
    const other = await createCategory(api, token, { name: "Eating out" });
    const startDate = "2026-01-01T00:00:00.000Z";
    await createBudget(token, { name: "Daily", categoryIds: [groceries.id], period: "DAILY", startDate });
    await createBudget(token, { name: "Monthly", categoryIds: [fuel.id], period: "MONTHLY", startDate });
    await createBudget(token, { name: "Yearly", categoryIds: [other.id], period: "YEARLY", startDate });

    const [daily, monthly, yearly] = await Promise.all(["Daily", "Monthly", "Yearly"].map((n) => progress(userId, n)));

    expect([daily.currentPeriod.start.toISOString(), daily.currentPeriod.end.toISOString()]).toEqual([
      "2026-12-11T00:00:00.000Z",
      "2026-12-12T00:00:00.000Z",
    ]);
    expect(monthly.currentPeriod.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(yearly.currentPeriod.start.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("follows the user's pay-cycle day for monthly budgets", async () => {
    const { token, userId, account, fuel } = await setUp();
    await api.patch("/users/me", { budgetCycleStartDay: 25 }, token);
    await createBudget(token, { name: "Monthly", categoryIds: [fuel.id], period: "MONTHLY", startDate: "2026-01-01T00:00:00.000Z" });
    await spend(token, account.id, fuel.id, 300, "2026-11-24T12:00:00.000Z"); // previous cycle
    await spend(token, account.id, fuel.id, 200, "2026-11-25T12:00:00.000Z"); // this cycle

    const monthly = await progress(userId, "Monthly");

    expect(monthly.currentPeriod.start.toISOString()).toBe("2026-11-25T00:00:00.000Z");
    expect(monthly.spent).toBe(200);
  });
});

describe("budget start dates", () => {
  it("counts nothing before a recurring budget's start date", async () => {
    const { token, userId, account, groceries } = await setUp();
    // Starts next Thursday; there is already spend this week.
    await createBudget(token, { name: "Future", categoryIds: [groceries.id], period: "WEEKLY", startDate: "2026-12-17T00:00:00.000Z" });
    await spend(token, account.id, groceries.id, 50, "2026-12-08T00:00:00.000Z");

    const future = await progress(userId, "Future");

    expect(future.started).toBe(false);
    expect(future.spent).toBe(0);
    expect(future.remaining).toBe(1000);
    // Shows the first period it will count: the week containing its start date.
    expect(future.currentPeriod.start.toISOString()).toBe("2026-12-14T00:00:00.000Z");
  });

  it("counts the whole current period once the budget has started", async () => {
    const { token, userId, account, groceries } = await setUp();
    // Started yesterday (Thursday); Tuesday's spend in the same week still counts.
    await createBudget(token, { name: "Started", categoryIds: [groceries.id], period: "WEEKLY", startDate: "2026-12-10T00:00:00.000Z" });
    await spend(token, account.id, groceries.id, 50, "2026-12-08T00:00:00.000Z");

    const started = await progress(userId, "Started");

    expect(started.started).toBe(true);
    expect(started.spent).toBe(50);
  });

  it("marks a custom budget as not started before its range", async () => {
    const { token, userId, groceries } = await setUp();
    await createBudget(token, {
      name: "Trip",
      categoryIds: [groceries.id],
      period: "CUSTOM",
      startDate: "2026-12-18T00:00:00.000Z",
      endDate: "2026-12-20T23:59:59.999Z",
    });

    const trip = await progress(userId, "Trip");

    expect(trip.started).toBe(false);
    expect(trip.spent).toBe(0);
  });

  it("counts a custom budget's range including its last moment", async () => {
    const { token, userId, account, groceries } = await setUp();
    await createBudget(token, {
      name: "Trip",
      categoryIds: [groceries.id],
      period: "CUSTOM",
      startDate: "2026-12-01T00:00:00.000Z",
      endDate: "2026-12-05T23:59:59.999Z",
    });
    await spend(token, account.id, groceries.id, 1, "2026-11-30T23:59:59.000Z"); // before
    await spend(token, account.id, groceries.id, 20, "2026-12-01T00:00:00.000Z");
    await spend(token, account.id, groceries.id, 30, "2026-12-05T23:59:59.999Z");
    await spend(token, account.id, groceries.id, 2, "2026-12-06T00:00:00.000Z"); // after

    const trip = await progress(userId, "Trip");

    expect(trip.started).toBe(true);
    expect(trip.spent).toBe(50);
  });
});

describe("editing a custom budget", () => {
  async function customBudget(token: string, categoryId: string) {
    const res = await createBudget(token, {
      name: "Trip",
      categoryIds: [categoryId],
      period: "CUSTOM",
      startDate: "2026-12-10T00:00:00.000Z",
      endDate: "2026-12-20T23:59:59.999Z",
    });
    return res.body.id as string;
  }

  it("saves a changed start date", async () => {
    const { token, groceries } = await setUp();
    const id = await customBudget(token, groceries.id);

    const res = await api.patch(`/budgets/${id}`, { startDate: "2026-12-12T00:00:00.000Z" }, token);

    expect(res.status).toBe(200);
    expect(res.body.startDate).toBe("2026-12-12T00:00:00.000Z");
  });

  it("refuses a start date on or after the end date, including against the stored end date", async () => {
    const { token, groceries } = await setUp();
    const id = await customBudget(token, groceries.id);

    const both = await api.patch(`/budgets/${id}`, { startDate: "2026-12-21T00:00:00.000Z", endDate: "2026-12-20T00:00:00.000Z" }, token);
    const againstStored = await api.patch(`/budgets/${id}`, { startDate: "2026-12-25T00:00:00.000Z" }, token);

    expect(both.status).toBe(400);
    expect(againstStored.status).toBe(400);
    expect((await api.get(`/budgets/${id}`, token)).body.startDate).toBe("2026-12-10T00:00:00.000Z");
  });
});

describe("budget progress queries", () => {
  afterEach(() => vi.restoreAllMocks());

  it("works out every budget's spend in one database query", async () => {
    const { token, userId, account, groceries, fuel } = await setUp();
    const startDate = "2026-01-01T00:00:00.000Z";
    await createBudget(token, { name: "Weekly", categoryIds: [groceries.id], period: "WEEKLY", startDate });
    await createBudget(token, { name: "Monthly", categoryIds: [fuel.id], period: "MONTHLY", startDate });
    await spend(token, account.id, groceries.id, 15, "2026-12-09T00:00:00.000Z");
    await spend(token, account.id, fuel.id, 400, "2026-12-02T00:00:00.000Z");

    // Spy on the client method only: spying on a model method such as
    // prisma.transaction.aggregate breaks it for later tests once restored.
    // The old per-budget code never called $queryRaw, so this still catches it.
    const raw = vi.spyOn(prisma, "$queryRaw");
    const budgets = await listBudgetsWithProgress(userId, NOW);

    expect(raw).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(budgets.map((b) => [b.name, b.spent]))).toEqual({ Weekly: 15, Monthly: 400 });
  });

  it("counts each budget's own categories and window, and only the user's expenses", async () => {
    const { token, userId, account, groceries, fuel } = await setUp();
    const other = await registerUser(api);
    const otherAccount = await createAccount(api, other.token);
    const otherCategory = await createCategory(api, other.token, { name: "Groceries" });
    const startDate = "2026-01-01T00:00:00.000Z";
    await createBudget(token, { name: "Both", categoryIds: [groceries.id, fuel.id], period: "MONTHLY", startDate });
    await createBudget(other.token, { name: "Theirs", categoryIds: [otherCategory.id], period: "MONTHLY", startDate });
    await spend(token, account.id, groceries.id, 10, "2026-12-03T00:00:00.000Z");
    await spend(token, account.id, fuel.id, 20, "2026-12-04T00:00:00.000Z");
    await api.post("/transactions", { accountId: account.id, categoryId: groceries.id, type: "INCOME", amount: 500, date: "2026-12-05T00:00:00.000Z" }, token);
    await spend(other.token, otherAccount.id, otherCategory.id, 999, "2026-12-05T00:00:00.000Z");

    const both = await progress(userId, "Both");

    expect(both.spent).toBe(30);
    expect((await listBudgetsWithProgress(userId, NOW)).map((b) => b.name)).toEqual(["Both"]);
  });

  it("reports nothing spent for a budget whose categories were all deleted", async () => {
    const { token, userId, groceries } = await setUp();
    await createBudget(token, { name: "Orphan", categoryIds: [groceries.id], period: "MONTHLY", startDate: "2026-01-01T00:00:00.000Z" });
    await api.delete(`/categories/${groceries.id}`, token);

    const orphan = await progress(userId, "Orphan");

    expect(orphan.spent).toBe(0);
    expect(orphan.categories).toEqual([]);
  });
});
