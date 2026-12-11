import { describe, expect, it } from "vitest";
import { balanceOf, createAccount, registerUser, useTestApi } from "./helpers";

const api = useTestApi();

describe("accounts", () => {
  it("creates, lists, reads, renames and deletes an account", async () => {
    const { token } = await registerUser(api);

    const created = await api.post("/accounts", { name: "Cheque", type: "CHECKING", balance: 1250.5 }, token);
    expect(created.status).toBe(201);
    expect(Number(created.body.balance)).toBe(1250.5);

    const list = await api.get("/accounts", token);
    expect(list.body.map((a: { id: string }) => a.id)).toEqual([created.body.id]);

    const renamed = await api.patch(`/accounts/${created.body.id}`, { name: "Everyday" }, token);
    expect(renamed.status).toBe(200);
    expect(renamed.body.name).toBe("Everyday");

    expect((await api.delete(`/accounts/${created.body.id}`, token)).status).toBe(204);
    expect((await api.get(`/accounts/${created.body.id}`, token)).status).toBe(404);
  });

  it("drops credit fields on asset accounts and keeps them on liability accounts", async () => {
    const { token } = await registerUser(api);
    const credit = { creditLimit: 20000, minimumPayment: 500, paymentDueDay: 25, interestRate: 21.5 };

    const asset = await api.post("/accounts", { name: "Savings", type: "SAVINGS", ...credit }, token);
    const card = await api.post("/accounts", { name: "Card", type: "CREDIT_CARD", ...credit }, token);

    expect(asset.body).toMatchObject({ creditLimit: null, minimumPayment: null, paymentDueDay: null, interestRate: null });
    expect(Number(card.body.creditLimit)).toBe(20000);
    expect(card.body.paymentDueDay).toBe(25);
  });

  it("rejects an unknown account type and a malformed id", async () => {
    const { token } = await registerUser(api);
    expect((await api.post("/accounts", { name: "X", type: "CRYPTO" }, token)).status).toBe(400);
    expect((await api.get("/accounts/not-a-uuid", token)).status).toBe(400);
  });

  it("hides one user's accounts from another", async () => {
    const owner = await registerUser(api);
    const other = await registerUser(api);
    const account = await createAccount(api, owner.token);

    expect((await api.get("/accounts", other.token)).body).toEqual([]);
    expect((await api.get(`/accounts/${account.id}`, other.token)).status).toBe(404);
    expect((await api.patch(`/accounts/${account.id}`, { name: "Mine now" }, other.token)).status).toBe(404);
    expect((await api.delete(`/accounts/${account.id}`, other.token)).status).toBe(404);

    expect((await api.get(`/accounts/${account.id}`, owner.token)).body.name).toBe(account.name);
  });

});

describe("changing an account's type", () => {
  it("flips the balance's sign between asset and liability, so net worth is unchanged", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { type: "CHECKING", balance: 500 });

    // R500 held becomes R500 in credit on a card (-500 owed).
    const toCard = await api.patch(`/accounts/${account.id}`, { type: "CREDIT_CARD" }, token);
    expect(toCard.status).toBe(200);
    expect(Number(toCard.body.balance)).toBe(-500);

    // Spending R100 on the card uses up R100 of that credit.
    await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 100 }, token);
    expect(await balanceOf(api, token, account.id)).toBe(-400);

    // Back to an asset: R400 held, the same as if it had never changed type.
    const back = await api.patch(`/accounts/${account.id}`, { type: "SAVINGS" }, token);
    expect(Number(back.body.balance)).toBe(400);
  });

  it("keeps the balance when the type stays on the same side", async () => {
    const { token } = await registerUser(api);
    const asset = await createAccount(api, token, { type: "CHECKING", balance: 500 });
    const card = await createAccount(api, token, { name: "Card", type: "CREDIT_CARD", balance: 300 });

    expect(Number((await api.patch(`/accounts/${asset.id}`, { type: "SAVINGS" }, token)).body.balance)).toBe(500);
    expect(Number((await api.patch(`/accounts/${card.id}`, { type: "CREDIT_ACCOUNT" }, token)).body.balance)).toBe(300);
    expect(Number((await api.patch(`/accounts/${asset.id}`, { name: "Renamed" }, token)).body.balance)).toBe(500);
  });

  it("clears credit fields when a liability becomes an asset", async () => {
    const { token } = await registerUser(api);
    const card = await api.post(
      "/accounts",
      { name: "Card", type: "CREDIT_CARD", balance: 0, creditLimit: 20000, minimumPayment: 500, paymentDueDay: 25, interestRate: 21.5 },
      token
    );

    const asset = await api.patch(`/accounts/${card.body.id}`, { type: "CHECKING", creditLimit: 1000 }, token);

    expect(asset.body).toMatchObject({ creditLimit: null, minimumPayment: null, paymentDueDay: null, interestRate: null });
  });

  it("keeps deleting a pre-change transaction consistent with the new type", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { type: "CHECKING", balance: 1000 });
    const expense = await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 200 }, token);

    await api.patch(`/accounts/${account.id}`, { type: "CREDIT_CARD" }, token);
    expect(await balanceOf(api, token, account.id)).toBe(-800);

    // Undoing the expense on what is now a card reduces what is owed by 200.
    await api.delete(`/transactions/${expense.body.id}`, token);
    expect(await balanceOf(api, token, account.id)).toBe(-1000);
  });
});
