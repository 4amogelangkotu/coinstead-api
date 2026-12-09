import { describe, expect, it } from "vitest";
import { balanceOf, createAccount, createCategory, registerUser, useTestApi } from "./helpers";

const api = useTestApi();

describe("transactions and account balances", () => {
  it("adds income to and subtracts expenses from an asset account", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 1000 });

    const income = await api.post("/transactions", { accountId: account.id, type: "INCOME", amount: 250.25 }, token);
    expect(income.status).toBe(201);
    await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 100 }, token);

    expect(await balanceOf(api, token, account.id)).toBe(1150.25);
  });

  it("treats a liability balance as the amount owed", async () => {
    const { token } = await registerUser(api);
    const card = await createAccount(api, token, { type: "CREDIT_CARD", balance: 500 });

    await api.post("/transactions", { accountId: card.id, type: "EXPENSE", amount: 200 }, token);
    expect(await balanceOf(api, token, card.id)).toBe(700);

    await api.post("/transactions", { accountId: card.id, type: "INCOME", amount: 300 }, token);
    expect(await balanceOf(api, token, card.id)).toBe(400);
  });

  it("reverses the balance change when a transaction is deleted", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 1000 });
    const card = await createAccount(api, token, { name: "Card", type: "CREDIT_CARD", balance: 0 });

    const expense = await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 400 }, token);
    const cardSpend = await api.post("/transactions", { accountId: card.id, type: "EXPENSE", amount: 150 }, token);

    expect((await api.delete(`/transactions/${expense.body.id}`, token)).status).toBe(204);
    expect((await api.delete(`/transactions/${cardSpend.body.id}`, token)).status).toBe(204);

    expect(await balanceOf(api, token, account.id)).toBe(1000);
    expect(await balanceOf(api, token, card.id)).toBe(0);
  });

  it("leaves the balance alone when description, category or date change", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 1000 });
    const category = await createCategory(api, token);
    const txn = await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 100 }, token);

    const updated = await api.patch(
      `/transactions/${txn.body.id}`,
      { description: "Weekly shop", categoryId: category.id, date: "2026-08-01T10:00:00.000Z" },
      token
    );

    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ description: "Weekly shop", categoryId: category.id, date: "2026-08-01T10:00:00.000Z" });
    expect(await balanceOf(api, token, account.id)).toBe(900);
  });

  it("only allows INCOME and EXPENSE through POST /transactions", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);
    const res = await api.post("/transactions", { accountId: account.id, type: "TRANSFER", amount: 10 }, token);
    expect(res.status).toBe(400);
  });

  it("refuses another user's account or category and leaves balances unchanged", async () => {
    const owner = await registerUser(api);
    const other = await registerUser(api);
    const ownerAccount = await createAccount(api, owner.token, { balance: 100 });
    const otherAccount = await createAccount(api, other.token, { balance: 100 });
    const otherCategory = await createCategory(api, other.token);

    const onOthersAccount = await api.post("/transactions", { accountId: otherAccount.id, type: "EXPENSE", amount: 10 }, owner.token);
    const withOthersCategory = await api.post(
      "/transactions",
      { accountId: ownerAccount.id, categoryId: otherCategory.id, type: "EXPENSE", amount: 10 },
      owner.token
    );

    expect(onOthersAccount.status).toBe(404);
    expect(withOthersCategory.status).toBe(404);
    expect(await balanceOf(api, owner.token, ownerAccount.id)).toBe(100);
    expect(await balanceOf(api, other.token, otherAccount.id)).toBe(100);
  });

  it("hides one user's transactions from another", async () => {
    const owner = await registerUser(api);
    const other = await registerUser(api);
    const account = await createAccount(api, owner.token, { balance: 100 });
    const txn = await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 10 }, owner.token);

    expect((await api.get("/transactions", other.token)).body.total).toBe(0);
    expect((await api.get(`/transactions/${txn.body.id}`, other.token)).status).toBe(404);
    expect((await api.patch(`/transactions/${txn.body.id}`, { description: "x" }, other.token)).status).toBe(404);
    expect((await api.delete(`/transactions/${txn.body.id}`, other.token)).status).toBe(404);
    expect(await balanceOf(api, owner.token, account.id)).toBe(90);
  });
});

describe("GET /transactions", () => {
  it("filters, searches case-insensitively, sorts and paginates", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token, { name: "Cheque" });
    const savings = await createAccount(api, token, { name: "Savings", type: "SAVINGS" });

    const add = (accountId: string, type: string, amount: number, description: string, date: string) =>
      api.post("/transactions", { accountId, type, amount, description, date }, token);
    await add(cheque.id, "EXPENSE", 50, "Woolworths Food", "2026-08-01T09:00:00.000Z");
    await add(cheque.id, "EXPENSE", 20, "Uber trip", "2026-08-02T09:00:00.000Z");
    await add(cheque.id, "INCOME", 1000, "Salary", "2026-08-03T09:00:00.000Z");
    await add(savings.id, "INCOME", 5, "Interest", "2026-08-04T09:00:00.000Z");

    const byAccount = await api.get(`/transactions?accountId=${cheque.id}`, token);
    expect(byAccount.body.total).toBe(3);

    const search = await api.get("/transactions?search=woolworths", token);
    expect(search.body.items.map((t: { description: string }) => t.description)).toEqual(["Woolworths Food"]);

    const expenses = await api.get("/transactions?type=EXPENSE", token);
    expect(expenses.body.total).toBe(2);

    const range = await api.get("/transactions?from=2026-08-02T00:00:00.000Z&to=2026-08-03T23:59:59.000Z", token);
    expect(range.body.total).toBe(2);

    const newestFirst = await api.get("/transactions", token);
    expect(newestFirst.body.items[0].description).toBe("Interest");

    const byAmount = await api.get("/transactions?sortBy=amount&sortDir=desc", token);
    expect(byAmount.body.items.map((t: { amount: string }) => Number(t.amount))).toEqual([1000, 50, 20, 5]);

    const page2 = await api.get("/transactions?pageSize=3&page=2", token);
    expect(page2.body).toMatchObject({ total: 4, page: 2, pageSize: 3 });
    expect(page2.body.items).toHaveLength(1);
  });
});

describe("POST /transactions/transfer", () => {
  it("creates two linked legs and moves money between asset accounts", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token, { name: "Cheque", balance: 1000 });
    const savings = await createAccount(api, token, { name: "Savings", type: "SAVINGS", balance: 0 });

    const res = await api.post("/transactions/transfer", { fromAccountId: cheque.id, toAccountId: savings.id, amount: 300 }, token);

    expect(res.status).toBe(201);
    const { outLeg, inLeg } = res.body;
    expect(outLeg).toMatchObject({ accountId: cheque.id, type: "TRANSFER", transferDirection: "OUT", description: "Transfer to Savings" });
    expect(inLeg).toMatchObject({ accountId: savings.id, type: "TRANSFER", transferDirection: "IN", description: "Transfer from Cheque" });
    expect(outLeg.transferGroupId).toBe(inLeg.transferGroupId);
    expect(await balanceOf(api, token, cheque.id)).toBe(700);
    expect(await balanceOf(api, token, savings.id)).toBe(300);
  });

  it("pays down a liability when transferring into it", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token, { balance: 1000 });
    const card = await createAccount(api, token, { name: "Card", type: "CREDIT_CARD", balance: 800 });

    await api.post("/transactions/transfer", { fromAccountId: cheque.id, toAccountId: card.id, amount: 500 }, token);

    expect(await balanceOf(api, token, cheque.id)).toBe(500);
    expect(await balanceOf(api, token, card.id)).toBe(300);
  });

  it("deletes both legs and restores both balances when one leg is deleted", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token, { balance: 1000 });
    const card = await createAccount(api, token, { name: "Card", type: "CREDIT_CARD", balance: 800 });
    const transfer = await api.post("/transactions/transfer", { fromAccountId: cheque.id, toAccountId: card.id, amount: 500 }, token);

    expect((await api.delete(`/transactions/${transfer.body.inLeg.id}`, token)).status).toBe(204);

    expect((await api.get(`/transactions/${transfer.body.outLeg.id}`, token)).status).toBe(404);
    expect(await balanceOf(api, token, cheque.id)).toBe(1000);
    expect(await balanceOf(api, token, card.id)).toBe(800);
  });

  it("refuses a transfer to the same account", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token, { balance: 1000 });
    const res = await api.post("/transactions/transfer", { fromAccountId: cheque.id, toAccountId: cheque.id, amount: 10 }, token);
    expect(res.status).toBe(400);
  });

  it("refuses another user's account on either side and moves no money", async () => {
    const owner = await registerUser(api);
    const other = await registerUser(api);
    const mine = await createAccount(api, owner.token, { balance: 1000 });
    const theirs = await createAccount(api, other.token, { balance: 1000 });

    const outTo = await api.post("/transactions/transfer", { fromAccountId: mine.id, toAccountId: theirs.id, amount: 10 }, owner.token);
    const inFrom = await api.post("/transactions/transfer", { fromAccountId: theirs.id, toAccountId: mine.id, amount: 10 }, owner.token);

    expect(outTo.status).toBe(404);
    expect(inFrom.status).toBe(404);
    expect(await balanceOf(api, owner.token, mine.id)).toBe(1000);
    expect(await balanceOf(api, other.token, theirs.id)).toBe(1000);
    expect((await api.get("/transactions", owner.token)).body.total).toBe(0);
  });
});
