import { describe, expect, it } from "vitest";
import { accountBalanceDelta, isLiabilityAccountType } from "../../../src/utils/accountLiability";

describe("isLiabilityAccountType", () => {
  it.each(["CREDIT_CARD", "CREDIT_ACCOUNT"])("treats %s as a liability", (type) => {
    expect(isLiabilityAccountType(type)).toBe(true);
  });

  it.each(["CHECKING", "SAVINGS", "CASH", "INVESTMENT"])("treats %s as an asset", (type) => {
    expect(isLiabilityAccountType(type)).toBe(false);
  });
});

describe("accountBalanceDelta", () => {
  it("passes the delta through unchanged for asset accounts", () => {
    expect(accountBalanceDelta("CHECKING", 100)).toBe(100);
    expect(accountBalanceDelta("SAVINGS", -40)).toBe(-40);
  });

  it("flips the sign for liability accounts, where balance is the amount owed", () => {
    // Spending (-100 to an asset) increases what is owed on a card.
    expect(accountBalanceDelta("CREDIT_CARD", -100)).toBe(100);
    // A payment (+100) reduces what is owed.
    expect(accountBalanceDelta("CREDIT_ACCOUNT", 100)).toBe(-100);
  });
});
