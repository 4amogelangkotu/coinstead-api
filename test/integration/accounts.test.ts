import { describe, expect, it } from "vitest";
import { createAccount, registerUser, useTestApi } from "./helpers";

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

  // Backlog: changing type between asset and liability keeps the stored balance,
  // which then means the opposite (money held becomes money owed). The fix is a
  // design choice (block the change, or convert the balance), so this stays a todo.
  it.todo("keeps the meaning of the balance when the type changes between asset and liability");
});
