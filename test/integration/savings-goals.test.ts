import { describe, expect, it } from "vitest";
import { createAccount, registerUser, useTestApi } from "./helpers";

const api = useTestApi();

async function setUp(balance = 5000) {
  const { token } = await registerUser(api);
  const account = await createAccount(api, token, { name: "Savings", type: "SAVINGS", balance });
  return { token, account };
}

function createGoal(token: string, body: object) {
  return api.post("/savings-goals", { name: "Goal", targetAmount: 10000, ...body }, token);
}

async function goalsByName(token: string) {
  const res = await api.get("/savings-goals", token);
  return Object.fromEntries((res.body as { name: string }[]).map((g) => [g.name, g])) as Record<string, any>;
}

describe("savings goal progress", () => {
  it("tracks the whole balance when a goal is alone on its account", async () => {
    const { token, account } = await setUp(5000);
    await createGoal(token, { name: "Emergency", accountId: account.id, targetAmount: 20000 });

    const { Emergency } = await goalsByName(token);

    expect(Emergency).toMatchObject({ currentAmount: 5000, percentUsed: 25, remaining: 15000, allocatedAmount: null, needsAllocation: false });
  });

  it("splits one account between goals by their allocations", async () => {
    const { token, account } = await setUp(5000);
    await createGoal(token, { name: "Holiday", accountId: account.id, allocatedAmount: 3000 });
    await createGoal(token, { name: "Car", accountId: account.id, allocatedAmount: 2000 });

    const { Holiday, Car } = await goalsByName(token);

    expect(Holiday.currentAmount).toBe(3000);
    expect(Car.currentAmount).toBe(2000);
  });

  it("gives an unallocated goal whatever its account holds beyond the others' allocations", async () => {
    const { token, account } = await setUp(5000);
    await createGoal(token, { name: "Emergency", accountId: account.id });
    await createGoal(token, { name: "Holiday", accountId: account.id, allocatedAmount: 1500 });

    const { Emergency, Holiday } = await goalsByName(token);

    expect(Emergency.currentAmount).toBe(3500);
    expect(Emergency.needsAllocation).toBe(false);
    expect(Holiday.currentAmount).toBe(1500);
  });

  it("asks for allocations when several goals on one account have none", async () => {
    const { token, account } = await setUp(5000);
    await createGoal(token, { name: "Holiday", accountId: account.id });
    await createGoal(token, { name: "Car", accountId: account.id });

    const { Holiday, Car } = await goalsByName(token);

    expect([Holiday.currentAmount, Car.currentAmount]).toEqual([0, 0]);
    expect([Holiday.needsAllocation, Car.needsAllocation]).toEqual([true, true]);
  });

  it("flags an account whose allocations add up to more than its balance", async () => {
    const { token, account } = await setUp(1000);
    await createGoal(token, { name: "Holiday", accountId: account.id, allocatedAmount: 800 });
    await createGoal(token, { name: "Car", accountId: account.id, allocatedAmount: 700 });
    await createGoal(token, { name: "Rest", accountId: account.id });

    const { Holiday, Car, Rest } = await goalsByName(token);

    expect([Holiday.overAllocated, Car.overAllocated, Rest.overAllocated]).toEqual([true, true, true]);
    expect(Holiday.currentAmount).toBe(800);
    expect(Rest.currentAmount).toBe(0);
  });

  it("keeps goals on different accounts apart", async () => {
    const { token, account } = await setUp(5000);
    const other = await createAccount(api, token, { name: "Investments", type: "INVESTMENT", balance: 9000 });
    await createGoal(token, { name: "Holiday", accountId: account.id, allocatedAmount: 1000 });
    await createGoal(token, { name: "Retirement", accountId: other.id });

    const { Retirement } = await goalsByName(token);

    expect(Retirement.currentAmount).toBe(9000);
    expect(Retirement.overAllocated).toBe(false);
  });
});

describe("changing allocations", () => {
  it("sets, changes and clears a goal's allocation", async () => {
    const { token, account } = await setUp(5000);
    const goal = await createGoal(token, { name: "Holiday", accountId: account.id });
    await createGoal(token, { name: "Car", accountId: account.id, allocatedAmount: 1000 });

    const set = await api.patch(`/savings-goals/${goal.body.id}`, { allocatedAmount: 2500 }, token);
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ allocatedAmount: 2500, currentAmount: 2500 });

    // Back to "whatever is left" on the account.
    const cleared = await api.patch(`/savings-goals/${goal.body.id}`, { allocatedAmount: null }, token);
    expect(cleared.body).toMatchObject({ allocatedAmount: null, currentAmount: 4000 });
  });

  it("refuses a negative allocation", async () => {
    const { token, account } = await setUp();
    const res = await createGoal(token, { name: "Holiday", accountId: account.id, allocatedAmount: -1 });
    expect(res.status).toBe(400);
  });

  it("works out a single goal's progress the same way as the list", async () => {
    const { token, account } = await setUp(5000);
    await createGoal(token, { name: "Holiday", accountId: account.id, allocatedAmount: 1200 });
    const rest = await createGoal(token, { name: "Rest", accountId: account.id });

    expect(rest.body.currentAmount).toBe(3800);
    expect((await api.get(`/savings-goals/${rest.body.id}`, token)).body.currentAmount).toBe(3800);
  });
});

describe("savings goal ownership", () => {
  it("refuses another user's account and hides goals from other users", async () => {
    const owner = await setUp();
    const other = await registerUser(api);
    const theirs = await createAccount(api, other.token);

    expect((await createGoal(owner.token, { name: "X", accountId: theirs.id })).status).toBe(404);

    const goal = await createGoal(owner.token, { name: "Mine", accountId: owner.account.id });
    expect((await api.get(`/savings-goals/${goal.body.id}`, other.token)).status).toBe(404);
    expect((await api.patch(`/savings-goals/${goal.body.id}`, { allocatedAmount: 1 }, other.token)).status).toBe(404);
    expect((await api.get("/savings-goals", other.token)).body).toEqual([]);
  });
});
