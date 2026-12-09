import { describe, expect, it } from "vitest";
import { extractTransactionsFromCsv } from "../../../src/modules/statement-imports/csv-parser";

const csv = (...lines: string[]) => lines.join("\n");

describe("extractTransactionsFromCsv", () => {
  describe("single signed amount column", () => {
    it("treats negative amounts as expenses and positive as income", () => {
      const result = extractTransactionsFromCsv(
        csv("Date,Description,Amount", "2026-08-01,Salary,15000.00", "2026-08-02,Woolworths,-523.40")
      );
      expect(result).toEqual([
        { date: "2026-08-01", description: "Salary", amount: 15000, type: "INCOME" },
        { date: "2026-08-02", description: "Woolworths", amount: 523.4, type: "EXPENSE" },
      ]);
    });

    it("reads accounting-style negatives in parentheses", () => {
      const [row] = extractTransactionsFromCsv(csv("Date,Description,Amount", "2026-08-02,Fuel,(450.00)"));
      expect(row).toMatchObject({ amount: 450, type: "EXPENSE" });
    });

    it("strips currency symbols and thousands separators", () => {
      const [row] = extractTransactionsFromCsv(csv("Date,Description,Amount", '2026-08-01,Bonus,"R12,345.67"'));
      expect(row).toMatchObject({ amount: 12345.67, type: "INCOME" });
    });

    it("lets a type column override the sign", () => {
      const result = extractTransactionsFromCsv(
        csv("Date,Description,Amount,Type", "2026-08-01,Refund,100.00,CR", "2026-08-02,Rent,8000.00,DR", "2026-08-03,Card fee,15.00,Debit")
      );
      expect(result.map((r) => r.type)).toEqual(["INCOME", "EXPENSE", "EXPENSE"]);
    });

    it("skips zero amounts", () => {
      expect(extractTransactionsFromCsv(csv("Date,Description,Amount", "2026-08-01,Nothing,0.00"))).toEqual([]);
    });
  });

  describe("separate debit and credit columns", () => {
    it("maps debits to expenses and credits to income", () => {
      const result = extractTransactionsFromCsv(
        csv("Date,Description,Debit,Credit", "2026-08-01,Groceries,250.00,", "2026-08-02,Interest,,12.34")
      );
      expect(result).toEqual([
        { date: "2026-08-01", description: "Groceries", amount: 250, type: "EXPENSE" },
        { date: "2026-08-02", description: "Interest", amount: 12.34, type: "INCOME" },
      ]);
    });

    it("falls through to the credit column when the debit is 0.00", () => {
      const [row] = extractTransactionsFromCsv(csv("Date,Description,Money Out,Money In", "2026-08-02,Transfer in,0.00,500.00"));
      expect(row).toMatchObject({ amount: 500, type: "INCOME" });
    });
  });

  describe("headers", () => {
    it("matches header aliases case-insensitively", () => {
      const [row] = extractTransactionsFromCsv(csv("Transaction Date,NARRATIVE,Transaction Amount", "2026-08-01,Coffee,-35.00"));
      expect(row).toEqual({ date: "2026-08-01", description: "Coffee", amount: 35, type: "EXPENSE" });
    });

    it("returns nothing when a required column is missing", () => {
      expect(extractTransactionsFromCsv(csv("Date,Amount", "2026-08-01,-35.00"))).toEqual([]);
      expect(extractTransactionsFromCsv(csv("Description,Amount", "Coffee,-35.00"))).toEqual([]);
      expect(extractTransactionsFromCsv(csv("Date,Description", "2026-08-01,Coffee"))).toEqual([]);
    });

    it("returns nothing for a header with no rows, or empty input", () => {
      expect(extractTransactionsFromCsv("Date,Description,Amount")).toEqual([]);
      expect(extractTransactionsFromCsv("")).toEqual([]);
    });
  });

  describe("CSV syntax", () => {
    it("honours quoted fields with commas and escaped quotes", () => {
      const [row] = extractTransactionsFromCsv(csv("Date,Description,Amount", '2026-08-01,"Pick n Pay, Sandton ""Mall""",-99.99'));
      expect(row.description).toBe('Pick n Pay, Sandton "Mall"');
    });

    it("accepts CRLF line endings and skips blank lines", () => {
      const result = extractTransactionsFromCsv("Date,Description,Amount\r\n\r\n2026-08-01,A,-1.00\r\n,,\r\n2026-08-02,B,-2.00\r\n");
      expect(result.map((r) => r.description)).toEqual(["A", "B"]);
    });

    it("skips rows without a parseable date or a description", () => {
      const result = extractTransactionsFromCsv(csv("Date,Description,Amount", "not a date,A,-1.00", "2026-08-01,,-2.00", "2026-08-03,C,-3.00"));
      expect(result.map((r) => r.description)).toEqual(["C"]);
    });
  });

  describe("dates", () => {
    it("reads compact YYYYMMDD dates", () => {
      const [row] = extractTransactionsFromCsv(csv("Date,Description,Amount", "20260801,A,-1.00"));
      expect(row.date).toBe("2026-08-01");
    });

    it("defaults ambiguous slash dates to day-month-year", () => {
      const [row] = extractTransactionsFromCsv(csv("Date,Description,Amount", "08/01/2026,A,-1.00"));
      expect(row.date).toBe("2026-01-08");
    });

    it("switches the whole file to month-day-year when one row proves it", () => {
      const result = extractTransactionsFromCsv(csv("Date,Description,Amount", "08/01/2026,A,-1.00", "07/25/2026,B,-2.00"));
      expect(result.map((r) => r.date)).toEqual(["2026-08-01", "2026-07-25"]);
    });

    it("stays day-month-year when one row proves that", () => {
      const result = extractTransactionsFromCsv(csv("Date,Description,Amount", "08/01/2026,A,-1.00", "25/07/2026,B,-2.00"));
      expect(result.map((r) => r.date)).toEqual(["2026-01-08", "2026-07-25"]);
    });

    it("expands two-digit years and accepts dash and dot separators", () => {
      const result = extractTransactionsFromCsv(csv("Date,Description,Amount", "25-07-26,A,-1.00", "26.07.2026,B,-2.00"));
      expect(result.map((r) => r.date)).toEqual(["2026-07-25", "2026-07-26"]);
    });

    it("falls back to the JavaScript date parser for other formats", () => {
      const [row] = extractTransactionsFromCsv(csv("Date,Description,Amount", "1 Aug 2026,A,-1.00"));
      expect(row.date).toBe("2026-08-01");
    });
  });
});
