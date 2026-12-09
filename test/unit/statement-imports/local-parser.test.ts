import { describe, expect, it } from "vitest";
import { extractTransactionsFromText } from "../../../src/modules/statement-imports/local-parser";

const text = (...lines: string[]) => lines.join("\n");

describe("extractTransactionsFromText", () => {
  it("takes the amount just before a running balance column", () => {
    const result = extractTransactionsFromText(
      text("01/08/2026 Salary ACME 15,000.00 20,000.00", "02/08/2026 Woolworths Sandton -523.40 19,476.60")
    );
    expect(result).toEqual([
      { date: "2026-08-01", description: "Salary ACME", amount: 15000, type: "INCOME" },
      { date: "2026-08-02", description: "Woolworths Sandton", amount: 523.4, type: "EXPENSE" },
    ]);
  });

  it("uses a lone number as the amount", () => {
    const [row] = extractTransactionsFromText("03/08/2026 Netflix -199.00");
    expect(row).toEqual({ date: "2026-08-03", description: "Netflix", amount: 199, type: "EXPENSE" });
  });

  it("reads parenthesised negatives and space thousands separators", () => {
    const result = extractTransactionsFromText(text("04/08/2026 Rent (8 500.00)", "05/08/2026 Bonus 1 234.56"));
    expect(result).toEqual([
      { date: "2026-08-04", description: "Rent", amount: 8500, type: "EXPENSE" },
      { date: "2026-08-05", description: "Bonus", amount: 1234.56, type: "INCOME" },
    ]);
  });

  it("reads day-month-year, ISO and named-month dates", () => {
    const result = extractTransactionsFromText(
      text("06/08/26 A -1.00", "2026-08-07 B -2.00", "08 Aug 2026 C -3.00", "9 September 2026 D -4.00")
    );
    expect(result.map((r) => r.date)).toEqual(["2026-08-06", "2026-08-07", "2026-08-08", "2026-09-09"]);
  });

  it("skips balance, total and header lines even when they carry a date", () => {
    const result = extractTransactionsFromText(
      text(
        "01/08/2026 Opening balance 5,000.00",
        "01/08/2026 Coffee -35.00 4,965.00",
        "31/08/2026 Closing balance 4,965.00",
        "Total 35.00",
        "Statement period 01/08/2026 to 31/08/2026"
      )
    );
    expect(result.map((r) => r.description)).toEqual(["Coffee"]);
  });

  it("skips lines with no leading date, no amount, no description or a zero amount", () => {
    const result = extractTransactionsFromText(
      text("Coffee -35.00", "01/08/2026 Coffee", "01/08/2026 -35.00", "01/08/2026 Reversal 0.00", "", "   ")
    );
    expect(result).toEqual([]);
  });

  it("collapses internal whitespace in descriptions", () => {
    const [row] = extractTransactionsFromText("01/08/2026   Pick   n   Pay    -99.99");
    expect(row.description).toBe("Pick n Pay");
  });
});
