import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { createAccount, createCategory, registerUser, useTestApi, type Api } from "./helpers";

const api = useTestApi();

// Every model holding a user's data maps to the export key that carries it.
// Models owned through a parent (BudgetCategory, ShoppingListItem) ride inside
// that parent's entries.
const EXPORT_KEY_BY_MODEL: Record<string, string> = {
  Account: "accounts",
  Category: "categories",
  Transaction: "transactions",
  Budget: "budgets",
  SavingsGoal: "savingsGoals",
  CategoryRule: "categoryRules",
  RecurringTransaction: "recurringTransactions",
  ShoppingList: "shoppingLists",
};

// One of everything a user can own.
async function fillAccount(api: Api, token: string) {
  const cheque = await createAccount(api, token, { name: "Cheque", balance: 1000 });
  const savings = await createAccount(api, token, { name: "Savings", type: "SAVINGS", balance: 5000 });
  const groceries = await createCategory(api, token, { name: "Groceries" });
  await api.post("/transactions", { accountId: cheque.id, categoryId: groceries.id, type: "EXPENSE", amount: 50 }, token);
  await api.post(
    "/budgets",
    { name: "Food", amount: 3000, period: "MONTHLY", categoryIds: [groceries.id] },
    token
  );
  await api.post("/savings-goals", { name: "Holiday", accountId: savings.id, targetAmount: 20000, allocatedAmount: 2000 }, token);
  await api.post("/category-rules", { keyword: "woolworths", categoryId: groceries.id }, token);
  await api.post(
    "/recurring-transactions",
    { accountId: cheque.id, toAccountId: savings.id, type: "TRANSFER", amount: 500, frequency: "MONTHLY", nextRunDate: "2027-01-25T00:00:00.000Z" },
    token
  );
  const list = await api.post("/shopping-lists", { name: "Weekend" }, token);
  await api.post(`/shopping-lists/${list.body.id}/items`, { name: "Milk", estimatedPrice: 25 }, token);
  return { groceries };
}

describe("GET /users/me/export", () => {
  it("covers every model that holds a user's data", () => {
    const userOwnedModels = Prisma.dmmf.datamodel.models
      .filter((m) => m.name !== "User" && m.fields.some((f) => f.name === "userId"))
      .map((m) => m.name)
      .sort();

    // A new model with a userId fails here until it is added to the export.
    expect(userOwnedModels).toEqual(Object.keys(EXPORT_KEY_BY_MODEL).sort());
  });

  it("includes one of everything the user owns", async () => {
    const { token } = await registerUser(api);
    const { groceries } = await fillAccount(api, token);

    const res = await api.get("/users/me/export", token);

    expect(res.status).toBe(200);
    for (const key of Object.values(EXPORT_KEY_BY_MODEL)) {
      expect(res.body[key], key).toHaveLength(key === "accounts" ? 2 : 1);
    }
    expect(res.body.budgets[0].categoryIds).toEqual([groceries.id]);
    expect(res.body.shoppingLists[0].items).toEqual([expect.objectContaining({ name: "Milk", checked: false })]);
    expect(res.body.savingsGoals[0]).toMatchObject({ name: "Holiday", allocatedAmount: "2000" });
    expect(res.body.recurringTransactions[0].toAccountId).toEqual(expect.any(String));
  });

  it("names the file after Coinstead and never includes the password hash", async () => {
    const { token } = await registerUser(api);

    const res = await fetch(`${api.origin()}/api/v1/users/me/export`, { headers: { Authorization: `Bearer ${token}` } });

    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="coinstead-export-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(await res.text()).not.toMatch(/passwordHash/);
  });

  it("contains nothing belonging to another user", async () => {
    const mine = await registerUser(api);
    const theirs = await registerUser(api);
    await fillAccount(api, theirs.token);

    const res = await api.get("/users/me/export", mine.token);

    for (const key of Object.values(EXPORT_KEY_BY_MODEL)) {
      expect(res.body[key], key).toEqual([]);
    }
  });
});
