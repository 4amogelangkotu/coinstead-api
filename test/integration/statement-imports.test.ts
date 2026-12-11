import { describe, expect, it } from "vitest";
import { createAccount, registerUser, useTestApi } from "./helpers";

const api = useTestApi();

async function parseCsv(token: string, accountId: string, csv: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  form.append("accountId", accountId);
  form.append("method", "local");
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("file", new Blob([csv], { type: "text/csv" }), "statement.csv");
  const res = await fetch(`${api.origin()}/api/v1/statement-imports/parse`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  return { status: res.status, body: (await res.json()) as any };
}

const STATEMENT = "Date,Description,Amount\n2026-12-06,Coffee,-35.00\n2026-12-06,Coffee,-35.00\n2026-12-07,Groceries,-410.00\n";

describe("statement import duplicate detection", () => {
  it("flags a transaction added by hand just after midnight local time", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 1000 });
    // Added at 01:30 on 6 Dec in South Africa = 23:30 UTC on 5 Dec.
    await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 35, date: "2026-12-05T23:30:00.000Z" }, token);

    const res = await parseCsv(token, account.id, STATEMENT, { timeZone: "Africa/Johannesburg" });

    expect(res.status).toBe(200);
    // Only one of the two coffees is already recorded.
    expect(res.body.transactions.map((t: { isDuplicate: boolean }) => t.isDuplicate)).toEqual([true, false, false]);
  });

  it("matches imported rows from an earlier import, whatever the zone", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 1000 });
    await api.post(
      "/statement-imports/commit",
      { accountId: account.id, transactions: [{ date: "2026-12-07T00:00:00.000Z", description: "Groceries", amount: 410, type: "EXPENSE" }] },
      token
    );

    for (const timeZone of ["Africa/Johannesburg", "America/New_York"]) {
      const res = await parseCsv(token, account.id, STATEMENT, { timeZone });
      expect(res.body.transactions[2].isDuplicate, timeZone).toBe(true);
    }
  });

  it("falls back to UTC days when no time zone is sent", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token, { balance: 1000 });
    await api.post("/transactions", { accountId: account.id, type: "EXPENSE", amount: 35, date: "2026-12-05T23:30:00.000Z" }, token);

    const res = await parseCsv(token, account.id, STATEMENT);

    expect(res.body.transactions[0].isDuplicate).toBe(false);
  });

  it("refuses an unknown time zone", async () => {
    const { token } = await registerUser(api);
    const account = await createAccount(api, token);

    const res = await parseCsv(token, account.id, STATEMENT, { timeZone: "Mars/Olympus_Mons" });

    expect(res.status).toBe(400);
  });

  it("never matches another account's transactions", async () => {
    const { token } = await registerUser(api);
    const cheque = await createAccount(api, token, { name: "Cheque", balance: 1000 });
    const card = await createAccount(api, token, { name: "Card", type: "CREDIT_CARD" });
    await api.post("/transactions", { accountId: card.id, type: "EXPENSE", amount: 410, date: "2026-12-07T10:00:00.000Z" }, token);

    const res = await parseCsv(token, cheque.id, STATEMENT, { timeZone: "Africa/Johannesburg" });

    expect(res.body.transactions[2].isDuplicate).toBe(false);
  });
});
